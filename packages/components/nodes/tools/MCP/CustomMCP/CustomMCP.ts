import { Tool } from '@langchain/core/tools'
import { ICommonObject, IDatabaseEntity, INode, INodeData, INodeOptionsValue, INodeParams } from '../../../../src/Interface'
import { MCPToolkit, validateMCPServerConfig, redactSensitiveInfo } from '../core'
import { getVars, prepareSandboxVars } from '../../../../src/utils'
import { DataSource } from 'typeorm'
import hash from 'object-hash'
import { z } from 'zod/v3'

const MAX_CONFIG_SIZE = 64 * 1024

const isSecurityCheckEnabled = (): boolean => {
    const securityCheck = process.env.CUSTOM_MCP_SECURITY_CHECK
    if (securityCheck === undefined || securityCheck === null) {
        return true
    }
    const lowerCheck = securityCheck.toLowerCase().trim()
    if (lowerCheck === 'false' || lowerCheck === '0' || lowerCheck === 'no') {
        console.warn(
            '[MCP Security] WARNING: CUSTOM_MCP_SECURITY_CHECK is disabled. This is strongly discouraged in production environments.'
        )
        return false
    }
    return true
}

const parseMCPServerConfig = (configString: string): any => {
    if (typeof configString !== 'string') {
        throw new Error('MCP Server Config must be a string')
    }

    if (configString.length === 0) {
        throw new Error('MCP Server Config cannot be empty')
    }

    if (configString.length > MAX_CONFIG_SIZE) {
        throw new Error(`MCP Server Config too large: maximum ${MAX_CONFIG_SIZE} bytes allowed`)
    }

    if (configString.includes('\0')) {
        throw new Error('MCP Server Config contains null byte')
    }

    try {
        return JSON.parse(configString)
    } catch (jsonError) {
        throw new Error(`Invalid JSON format in MCP Server Config: ${(jsonError as Error).message}`)
    }
}

const mcpServerConfig = `{
    "command": "npx",
    "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/files"]
}`

const howToUseCode = `
You can use variables in the MCP Server Config with double curly braces \`{{ }}\` and prefix \`$vars.<variableName>\`. 

For example, you have a variable called "var1":
\`\`\`json
{
    "command": "docker",
    "args": [
        "run",
        "-i",
        "--rm",
        "-e", "API_TOKEN"
    ],
    "env": {
        "API_TOKEN": "{{$vars.var1}}"
    }
}
\`\`\`

For example, when using SSE, you can use the variable "var1" in the headers:
\`\`\`json
{
    "url": "https://api.example.com/endpoint/sse",
    "headers": {
        "Authorization": "Bearer {{$vars.var1}}"
    }
}
\`\`\`
`

class Custom_MCP implements INode {
    label: string
    name: string
    version: number
    description: string
    type: string
    icon: string
    category: string
    baseClasses: string[]
    documentation: string
    credential: INodeParams
    inputs: INodeParams[]

    constructor() {
        this.label = 'Custom MCP'
        this.name = 'customMCP'
        this.version = 1.1
        this.type = 'Custom MCP Tool'
        this.icon = 'customMCP.png'
        this.category = 'Tools (MCP)'
        this.description = 'Custom MCP Config'
        this.documentation = 'https://github.com/modelcontextprotocol/servers/tree/main/src/brave-search'
        this.inputs = [
            {
                label: 'MCP Server Config',
                name: 'mcpServerConfig',
                type: 'code',
                hideCodeExecute: true,
                hint: {
                    label: 'How to use',
                    value: howToUseCode
                },
                placeholder: mcpServerConfig,
                warning:
                    process.env.CUSTOM_MCP_PROTOCOL === 'sse'
                        ? 'Only Remote MCP with url is supported. Read more <a href="https://docs.flowiseai.com/tutorials/tools-and-mcp#streamable-http-recommended" target="_blank">here</a>'
                        : undefined
            },
            {
                label: 'Available Actions',
                name: 'mcpActions',
                type: 'asyncMultiOptions',
                loadMethod: 'listActions',
                refresh: true
            }
        ]
        this.baseClasses = ['Tool']
    }

    //@ts-ignore
    loadMethods = {
        listActions: async (nodeData: INodeData, options: ICommonObject): Promise<INodeOptionsValue[]> => {
            try {
                const toolset = await this.getTools(nodeData, options)
                toolset.sort((a: any, b: any) => a.name.localeCompare(b.name))

                return toolset.map(({ name, ...rest }) => ({
                    label: name.toUpperCase(),
                    name: name,
                    description: rest.description || name
                }))
            } catch (error) {
                return [
                    {
                        label: 'No Available Actions',
                        name: 'error',
                        description: 'No available actions, please check your API key and refresh'
                    }
                ]
            }
        }
    }

    async init(nodeData: INodeData, _: string, options: ICommonObject): Promise<any> {
        const tools = await this.getTools(nodeData, options)

        const _mcpActions = nodeData.inputs?.mcpActions
        let mcpActions = []
        if (_mcpActions) {
            try {
                mcpActions = typeof _mcpActions === 'string' ? JSON.parse(_mcpActions) : _mcpActions
            } catch (error) {
                console.error('Error parsing mcp actions:', error)
            }
        }

        return tools.filter((tool: any) => mcpActions.includes(tool.name))
    }

    async getTools(nodeData: INodeData, options: ICommonObject): Promise<Tool[]> {
        const mcpServerConfigRaw = nodeData.inputs?.mcpServerConfig as string
        if (!mcpServerConfigRaw) {
            throw new Error('MCP Server Config is required')
        }

        let sandbox: ICommonObject = {}
        const workspaceId = options?.searchOptions?.workspaceId?._value || options?.workspaceId

        if (mcpServerConfigRaw.includes('$vars')) {
            const appDataSource = options.appDataSource as DataSource
            const databaseEntities = options.databaseEntities as IDatabaseEntity
            const optionsWithWorkspaceId = options.workspaceId ? options : { ...options, workspaceId }
            const variables = await getVars(appDataSource, databaseEntities, nodeData, optionsWithWorkspaceId)
            sandbox['$vars'] = prepareSandboxVars(variables)
        }

        let parsedConfig: any
        try {
            parsedConfig = parseMCPServerConfig(mcpServerConfigRaw)
        } catch (parseError) {
            throw new Error(`MCP Config parse error: ${(parseError as Error).message}`)
        }

        const cacheKey = hash({ workspaceId, canonicalConfig: parsedConfig, sandbox })

        if (options.cachePool) {
            const cachedResult = await options.cachePool.getMCPCache(cacheKey)
            if (cachedResult) {
                return cachedResult.tools
            }
        }

        try {
            let serverParams
            if (typeof parsedConfig === 'object' && parsedConfig !== null) {
                serverParams = substituteVariablesInObject(parsedConfig, sandbox)
            } else {
                throw new Error('Invalid MCP config: expected an object')
            }

            const securityEnabled = isSecurityCheckEnabled()
            if (securityEnabled) {
                try {
                    validateMCPServerConfig(serverParams)
                } catch (validationError) {
                    const redactedConfig = redactSensitiveInfo(serverParams)
                    console.error(`[MCP Security] Validation failed for config: ${JSON.stringify(redactedConfig)}`)
                    throw new Error(`Security validation failed: ${(validationError as Error).message}`)
                }
            }

            let toolkit: MCPToolkit
            if (process.env.CUSTOM_MCP_PROTOCOL === 'sse') {
                toolkit = new MCPToolkit(serverParams, 'sse')
            } else if (serverParams?.command === undefined) {
                toolkit = new MCPToolkit(serverParams, 'sse')
            } else {
                toolkit = new MCPToolkit(serverParams, 'stdio')
            }

            await toolkit.initialize()

            const tools = toolkit.tools ?? []

            if (options.cachePool) {
                await options.cachePool.addMCPCache(cacheKey, { toolkit, tools })
            }

            return tools as Tool[]
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error)
            throw new Error(`MCP Server Config error: ${errorMessage}`)
        }
    }
}

function substituteVariablesInObject(obj: any, sandbox: any): any {
    if (typeof obj === 'string') {
        // Replace variables in string values
        return substituteVariablesInString(obj, sandbox)
    } else if (Array.isArray(obj)) {
        // Recursively process arrays
        return obj.map((item) => substituteVariablesInObject(item, sandbox))
    } else if (obj !== null && typeof obj === 'object') {
        // Recursively process object properties
        const result: any = {}
        for (const [key, value] of Object.entries(obj)) {
            result[key] = substituteVariablesInObject(value, sandbox)
        }
        return result
    }
    // Return primitive values as-is
    return obj
}

function substituteVariablesInString(str: string, sandbox: any): string {
    // Use regex to find {{$variableName.property}} patterns and replace with sandbox values
    return str.replace(/\{\{\$([a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*)\}\}/g, (match, variablePath) => {
        try {
            // Split the path into parts (e.g., "vars.testvar1" -> ["vars", "testvar1"])
            const pathParts = variablePath.split('.')

            // Start with the sandbox object
            let current = sandbox

            // Navigate through the path
            for (const part of pathParts) {
                // For the first part, check if it exists with $ prefix
                if (current === sandbox) {
                    const sandboxKey = `$${part}`
                    if (Object.keys(current).includes(sandboxKey)) {
                        current = current[sandboxKey]
                    } else {
                        // If the key doesn't exist, return the original match
                        return match
                    }
                } else {
                    // For subsequent parts, access directly
                    if (current && typeof current === 'object' && part in current) {
                        current = current[part]
                    } else {
                        // If the property doesn't exist, return the original match
                        return match
                    }
                }
            }

            // Return the resolved value, converting to string if necessary
            return typeof current === 'string' ? current : JSON.stringify(current)
        } catch (error) {
            // If any error occurs during resolution, return the original match
            console.warn(`Error resolving variable ${match}:`, error)
            return match
        }
    })
}

module.exports = { nodeClass: Custom_MCP }
