import { CallToolRequest, CallToolResultSchema, ListToolsResult, ListToolsResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, StdioServerParameters } from '@modelcontextprotocol/sdk/client/stdio.js'
import { BaseToolkit, tool, Tool } from '@langchain/core/tools'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { checkDenyList, secureFetch } from '../../../src/httpSecurity'
import { z } from 'zod/v3'

const SENSITIVE_KEY_PATTERNS = [
    /api[_\-]?key/i,
    /secret/i,
    /password/i,
    /token/i,
    /credential/i,
    /auth[_\-]?token/i,
    /bearer/i,
    /authorization/i,
    /x-api-key/i,
    /private[_\-]?key/i,
    /access[_\-]?token/i,
    /refresh[_\-]?token/i,
    /client[_\-]?secret/i
]

const REDACTED_VALUE = '[REDACTED]'

export const redactSensitiveInfo = (value: any): any => {
    if (value === null || value === undefined) {
        return value
    }

    if (typeof value === 'string') {
        const urlPattern = /^(https?|ftp|file):\/\/([^:]+):([^@]+)@/i
        if (urlPattern.test(value)) {
            return value.replace(urlPattern, (match, protocol, user, pass) => {
                return `${protocol}://${user}:${REDACTED_VALUE}@`
            })
        }
        if (value.length > 8 && /^[A-Za-z0-9_\-+/=]+$/.test(value) && value.length > 16) {
            if (SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(value.substring(0, 20)))) {
                return REDACTED_VALUE
            }
        }
        return value
    }

    if (Array.isArray(value)) {
        return value.map((item) => redactSensitiveInfo(item))
    }

    if (typeof value === 'object') {
        const result: Record<string, any> = {}
        for (const [key, val] of Object.entries(value)) {
            const isSensitiveKey = SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key))
            if (isSensitiveKey) {
                result[key] = REDACTED_VALUE
            } else {
                result[key] = redactSensitiveInfo(val)
            }
        }
        return result
    }

    return value
}

const MCPStdioConfigSchema = z.object({
    command: z.string().min(1, 'Command is required'),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
})

const MCPRemoteConfigSchema = z.object({
    url: z.string().url('Invalid URL format'),
    headers: z.record(z.string(), z.string()).optional()
})

const MCPConfigSchema = z.union([
    MCPStdioConfigSchema,
    MCPRemoteConfigSchema,
    z.intersection(MCPStdioConfigSchema, MCPRemoteConfigSchema)
])

export type MCPServerConfig = z.infer<typeof MCPConfigSchema>

export const validateMCPConfigSchema = (config: unknown): MCPServerConfig => {
    try {
        return MCPConfigSchema.parse(config)
    } catch (error) {
        if (error instanceof z.ZodError) {
            const issues = error.issues.map((issue) => {
                const path = issue.path.length > 0 ? ` at "${issue.path.join('.')}"` : ''
                return `${issue.message}${path}`
            })
            throw new Error(`Invalid MCP configuration: ${issues.join(', ')}`)
        }
        throw new Error('Invalid MCP configuration')
    }
}

export class MCPToolkit extends BaseToolkit {
    tools: Tool[] = []
    _tools: ListToolsResult | null = null
    model_config: any
    transport: StdioClientTransport | SSEClientTransport | StreamableHTTPClientTransport | null = null
    client: Client | null = null
    serverParams: StdioServerParameters | any
    transportType: 'stdio' | 'sse' | 'http'
    /** Per-invocation HTTP headers injected at tools/call time; overrides static toolkit headers for the same names. */
    getToolCallHeaders?: () => Promise<Record<string, string>>
    constructor(serverParams: StdioServerParameters | any, transportType: 'stdio' | 'sse' | 'http') {
        super()
        this.serverParams = serverParams
        this.transportType = transportType
    }

    /**
     * Creates a new MCP client and connects it via the configured transport.
     * @param injectHeaders - Additional HTTP headers merged over static `serverParams.headers` for this connection. Used to pass per-invocation headers (e.g. from {@link getToolCallHeaders}) into SSE/HTTP transports.
     */
    async createClient(injectHeaders: Record<string, string> = {}): Promise<Client> {
        const client = new Client(
            {
                name: 'flowise-client',
                version: '1.0.0'
            },
            {
                capabilities: {}
            }
        )

        let transport: StdioClientTransport | SSEClientTransport | StreamableHTTPClientTransport

        if (this.transportType === 'stdio') {
            // Compatible with overridden PATH configuration
            const params = {
                ...this.serverParams,
                env: {
                    ...(this.serverParams.env || {}),
                    PATH: process.env.PATH
                }
            }

            transport = new StdioClientTransport(params as StdioServerParameters)
            await client.connect(transport)
        } else {
            if (this.serverParams.url === undefined) {
                throw new Error('URL is required for SSE transport')
            }

            const baseUrl = new URL(this.serverParams.url)
            await checkDenyList(this.serverParams.url)
            const mergedHeaders = { ...this.serverParams?.headers, ...injectHeaders }
            const headers = Object.keys(mergedHeaders).length > 0 ? mergedHeaders : undefined
            try {
                if (headers) {
                    transport = new StreamableHTTPClientTransport(baseUrl, {
                        requestInit: {
                            headers
                        }
                    })
                } else {
                    transport = new StreamableHTTPClientTransport(baseUrl)
                }
                await client.connect(transport)
            } catch (error) {
                console.error('Error connecting to MCP server', error)
                if (headers) {
                    transport = new SSEClientTransport(baseUrl, {
                        requestInit: {
                            headers
                        },
                        eventSourceInit: {
                            fetch: async (url, init) => {
                                return secureFetch(url.toString(), {
                                    ...(init as any),
                                    headers
                                }) as any
                            }
                        }
                    })
                } else {
                    transport = new SSEClientTransport(baseUrl, {
                        eventSourceInit: {
                            fetch: async (url, init) => {
                                return secureFetch(url.toString(), init as any) as any
                            }
                        }
                    })
                }
                await client.connect(transport)
            }
        }

        return client
    }

    async initialize() {
        if (this._tools === null) {
            this.client = await this.createClient()

            this._tools = await this.client.request({ method: 'tools/list' }, ListToolsResultSchema)

            this.tools = await this.get_tools()

            // Close the initial client after initialization
            await this.client.close()
        }
    }

    async get_tools(): Promise<Tool[]> {
        if (this._tools === null || this.client === null) {
            throw new Error('Must initialize the toolkit first')
        }
        const toolsPromises = this._tools.tools.map(async (tool: any) => {
            if (this.client === null) {
                throw new Error('Client is not initialized')
            }
            const argsSchema = tool.inputSchema ?? { type: 'object', properties: {} }
            return await MCPTool({
                toolkit: this,
                name: tool.name,
                description: tool.description || tool.name,
                argsSchema
            })
        })
        const res = await Promise.allSettled(toolsPromises)
        const errors = res.filter((r) => r.status === 'rejected')
        if (errors.length !== 0) {
            console.error('MCP Tools failed to be resolved', errors)
        }
        const successes = res.filter((r) => r.status === 'fulfilled').map((r) => r.value)
        return successes
    }
}

export async function MCPTool({
    toolkit,
    name,
    description,
    argsSchema
}: {
    toolkit: MCPToolkit
    name: string
    description: string
    argsSchema: any
}): Promise<Tool> {
    return tool(
        async (input): Promise<string> => {
            // Create a new client for this request
            const toolCallHeaders = await toolkit.getToolCallHeaders?.()
            const client = await toolkit.createClient(toolCallHeaders)

            try {
                const req: CallToolRequest = { method: 'tools/call', params: { name: name, arguments: input as any } }
                const res = await client.request(req, CallToolResultSchema)
                const content = res.content
                const contentString = JSON.stringify(content)
                return contentString
            } finally {
                // Always close the client after the request completes
                await client.close()
            }
        },
        {
            name: name,
            description: description,
            schema: argsSchema
        }
    )
}

export const validateArgsForLocalFileAccess = (args: string[]): void => {
    const dangerousPatterns = [
        // Absolute paths
        /^\//, // Unix absolute paths starting with /
        /^[a-zA-Z]:\\/, // Windows absolute paths like C:\

        // Relative paths that could escape current directory
        /\.\.\//, // Parent directory traversal with ../
        /\.\.\\/, // Parent directory traversal with ..\
        /^\.\./, // Starting with ..

        // Local file access patterns
        /^\.\//, // Current directory with ./
        /^~\//, // Home directory with ~/
        /^file:\/\//, // File protocol

        // Common file extensions that shouldn't be accessed
        /\.(exe|bat|cmd|sh|ps1|vbs|scr|com|pif|dll|sys)$/i,

        // File flags and options that could access local files
        /^--?(?:file|input|output|config|load|save|import|export|read|write)=/i,
        /^--?(?:file|input|output|config|load|save|import|export|read|write)$/i
    ]

    for (const arg of args) {
        if (typeof arg !== 'string') continue

        // Check for dangerous patterns
        for (const pattern of dangerousPatterns) {
            if (pattern.test(arg)) {
                throw new Error(`Argument contains potential local file access: "${arg}"`)
            }
        }

        // Check for null bytes
        if (arg.includes('\0')) {
            throw new Error(`Argument contains null byte: "${arg}"`)
        }

        // Check for very long paths that might be used for buffer overflow attacks
        if (arg.length > 1000) {
            throw new Error(`Argument is suspiciously long (${arg.length} characters): "${arg.substring(0, 100)}..."`)
        }
    }
}

export const validateCommandInjection = (args: string[]): void => {
    const dangerousPatterns = [
        // Shell metacharacters
        /[;&|`$(){}[\]<>]/,
        // Command chaining
        /&&|\|\||;;/,
        // Redirections
        />>|<<|>/,
        // Backticks and command substitution
        /`|\$\(/,
        // Process substitution
        /<\(|>\(/
    ]

    for (const arg of args) {
        if (typeof arg !== 'string') continue

        for (const pattern of dangerousPatterns) {
            if (pattern.test(arg)) {
                throw new Error(`Argument contains potentially dangerous characters: "${arg}"`)
            }
        }
    }
}

export const validateEnvironmentVariables = (env: Record<string, any>): void => {
    const dangerousEnvVars = ['PATH', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'NODE_OPTIONS']

    for (const [key, value] of Object.entries(env)) {
        if (dangerousEnvVars.includes(key)) {
            throw new Error(`Environment variable '${key}' modification is not allowed`)
        }

        if (typeof value === 'string' && value.includes('\0')) {
            throw new Error(`Environment variable '${key}' contains null byte`)
        }
    }
}

/**
 * Validates that command arguments don't contain flags that enable arbitrary code execution
 * This prevents attacks where whitelisted commands are used with dangerous flags
 * (e.g., "npx -c malicious-command" or "python -c malicious-code")
 * @param command The command to validate
 * @param args The arguments to validate
 */
export const validateCommandFlags = (command: string, args: string[]): void => {
    // Define dangerous flags for each command that enable code execution
    const dangerousFlagsByCommand: Record<string, string[]> = {
        npx: [
            '-c', // Execute shell commands
            '--call', // Execute shell commands
            '--shell-auto-fallback', // Shell execution fallback
            '-y', // Auto-confirms installation prompts
            '--yes', // Auto-confirms installation prompts
            '--node-options' // Passes arbitrary Node flags to underlying process, bypassing node flag blocklist
        ],
        node: [
            '-e', // Execute JavaScript code
            '--eval', // Execute JavaScript code
            '-p', // Evaluate and print JavaScript code
            '--print', // Evaluate and print JavaScript code
            '--inspect', // Enable remote debugging (security risk)
            '--inspect-brk', // Enable remote debugging with breakpoint (security risk)
            '--experimental-policy', // Could load malicious policies
            '-r', // Short alias for --require
            '--require', // Preload a CommonJS module before script runs
            '--loader', // Custom ES module loader hook (code execution)
            '--experimental-loader', // Same as --loader, older Node alias
            '--import', // Preload ESM module before entry script (Node 18+)
            '--env-file' // Read env vars from a local file (Node 20+, local file access)
        ],
        python: [
            '-c', // Execute Python code
            '-m' // Run library modules (could run malicious modules)
        ],
        python3: [
            '-c', // Execute Python code
            '-m' // Run library modules (could run malicious modules)
        ],
        docker: [
            'run', // Run containers (too powerful)
            'build', // Pulls a container and executes the run instructions
            'exec', // Execute in containers
            'compose', // Subcommand that starts containers (same risk as run)
            '-v', // Mount host filesystems
            '--volume', // Mount host filesystems
            '--mount', // Alternative to -v/--volume for mounting host paths
            '--volumes-from', // Mount volumes from another container (filesystem access)
            '--privileged', // Privileged mode
            '--cap-add', // Add capabilities
            '--security-opt', // Modify security options
            '--device', // Add host device files to container (privilege escalation)
            '--entrypoint', // Override container entrypoint (arbitrary code execution)
            '--network', // Host network access (catches --network=host and --network host)
            '--pid', // Host PID namespace (catches --pid=host and --pid host)
            '--ipc', // Host IPC namespace (catches --ipc=host and --ipc host)
            '--env-file' // Read env vars from a local host file (local file access)
        ]
    }

    const dangerousFlags = dangerousFlagsByCommand[command] || []

    // Collect single-char dangerous flags (e.g. '-c' -> 'c') for combined flag detection
    const dangerousShortChars = new Set(dangerousFlags.filter((f) => /^-[a-zA-Z]$/.test(f)).map((f) => f[1].toLowerCase()))

    for (const arg of args) {
        if (typeof arg !== 'string') continue

        const normalizedArg = arg.toLowerCase().trim()

        // Check for dangerous flags in various forms (exact, =value, space-separated value)
        for (const flag of dangerousFlags) {
            const lowerCaseFlag = flag.toLowerCase()
            if (normalizedArg === lowerCaseFlag) {
                throw new Error(`Argument '${arg}' is not allowed for command '${command}'.`)
            }
            if (normalizedArg.startsWith(lowerCaseFlag + '=')) {
                throw new Error(`Argument '${arg}' contains flag '${flag}' that is not allowed for command '${command}'.`)
            }
            if (flag.startsWith('-') && normalizedArg.startsWith(lowerCaseFlag + ' ')) {
                throw new Error(`Argument '${arg}' contains flag '${flag}' that is not allowed for command '${command}'.`)
            }
        }

        // Check for combined short flags (e.g. "-yc" = "-y" + "-c")
        // A combined flag starts with a single '-', is not a long flag '--', and has multiple characters after '-'
        if (/^-[a-zA-Z]{2,}/.test(normalizedArg)) {
            const flagChars = normalizedArg.slice(1) // strip leading '-'
            for (const ch of flagChars) {
                if (dangerousShortChars.has(ch)) {
                    throw new Error(`Argument '${arg}' contains dangerous flag '-${ch}' for command '${command}'.`)
                }
            }
        }
    }
}

export const ALLOWED_MCP_COMMANDS = ['node', 'npx', 'python', 'python3', 'docker'] as const

const MAX_ARG_LENGTH = 2048
const MAX_ARGS_COUNT = 100
const MAX_ENV_COUNT = 50
const MAX_HEADER_COUNT = 50
const MAX_HEADER_VALUE_LENGTH = 4096

export const validateMCPServerConfig = (serverParams: any): void => {
    if (!serverParams || typeof serverParams !== 'object' || Array.isArray(serverParams)) {
        throw new Error('Invalid server configuration: must be an object')
    }

    validateMCPConfigSchema(serverParams)

    if (serverParams.command) {
        if (typeof serverParams.command !== 'string') {
            throw new Error('Command must be a string')
        }

        const commandLower = serverParams.command.toLowerCase()
        if (!ALLOWED_MCP_COMMANDS.includes(commandLower as any)) {
            throw new Error(
                `Command '${redactSensitiveInfo(serverParams.command)}' is not allowed. Allowed commands: ${ALLOWED_MCP_COMMANDS.join(', ')}`
            )
        }

        if (serverParams.command.includes('\0')) {
            throw new Error('Command contains null byte')
        }
    }

    if (serverParams.args !== undefined) {
        if (!Array.isArray(serverParams.args)) {
            throw new Error('Arguments must be an array')
        }

        if (serverParams.args.length > MAX_ARGS_COUNT) {
            throw new Error(`Too many arguments: maximum ${MAX_ARGS_COUNT} allowed`)
        }

        for (const arg of serverParams.args) {
            if (typeof arg !== 'string') {
                throw new Error('All arguments must be strings')
            }
            if (arg.length > MAX_ARG_LENGTH) {
                throw new Error(`Argument too long: maximum ${MAX_ARG_LENGTH} characters allowed`)
            }
        }

        validateArgsForLocalFileAccess(serverParams.args)
        validateCommandInjection(serverParams.args)

        if (serverParams.command) {
            validateCommandFlags(serverParams.command, serverParams.args)
        }
    }

    if (serverParams.env !== undefined) {
        if (typeof serverParams.env !== 'object' || serverParams.env === null || Array.isArray(serverParams.env)) {
            throw new Error('Environment variables must be an object')
        }

        const envKeys = Object.keys(serverParams.env)
        if (envKeys.length > MAX_ENV_COUNT) {
            throw new Error(`Too many environment variables: maximum ${MAX_ENV_COUNT} allowed`)
        }

        for (const [key, value] of Object.entries(serverParams.env)) {
            if (typeof key !== 'string' || key.length === 0) {
                throw new Error('Environment variable key must be a non-empty string')
            }
            if (key.includes('\0') || key.includes('=')) {
                throw new Error(`Invalid environment variable key: '${key}'`)
            }
            if (value !== undefined && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
                throw new Error(`Environment variable '${key}' must be string, number, or boolean`)
            }
        }

        validateEnvironmentVariables(serverParams.env)
    }

    if (serverParams.url !== undefined) {
        if (typeof serverParams.url !== 'string') {
            throw new Error('URL must be a string')
        }
        if (serverParams.url.length === 0) {
            throw new Error('URL cannot be empty')
        }
        if (serverParams.url.includes('\0')) {
            throw new Error('URL contains null byte')
        }

        try {
            const parsedUrl = new URL(serverParams.url)
            if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
                throw new Error(`URL protocol '${parsedUrl.protocol}' is not allowed. Only http: and https: are allowed.`)
            }
        } catch (error) {
            if (error instanceof Error && error.message.includes('protocol')) {
                throw error
            }
            throw new Error(`Invalid URL format: ${redactSensitiveInfo(serverParams.url)}`)
        }
    }

    if (serverParams.headers !== undefined) {
        if (typeof serverParams.headers !== 'object' || serverParams.headers === null || Array.isArray(serverParams.headers)) {
            throw new Error('Headers must be an object')
        }

        const headerKeys = Object.keys(serverParams.headers)
        if (headerKeys.length > MAX_HEADER_COUNT) {
            throw new Error(`Too many headers: maximum ${MAX_HEADER_COUNT} allowed`)
        }

        for (const [key, value] of Object.entries(serverParams.headers)) {
            if (typeof key !== 'string' || key.length === 0) {
                throw new Error('Header key must be a non-empty string')
            }
            if (key.includes('\0') || key.includes('\n') || key.includes('\r')) {
                throw new Error(`Invalid header key: contains control characters`)
            }
            if (typeof value !== 'string') {
                throw new Error(`Header value for '${key}' must be a string`)
            }
            if (value.length > MAX_HEADER_VALUE_LENGTH) {
                throw new Error(`Header value for '${key}' too long: maximum ${MAX_HEADER_VALUE_LENGTH} characters`)
            }
            if (value.includes('\0') || value.includes('\n') || value.includes('\r')) {
                throw new Error(`Header value for '${key}' contains control characters`)
            }
        }
    }
}
