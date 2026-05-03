import {
    validateCommandFlags,
    validateCommandInjection,
    validateArgsForLocalFileAccess,
    validateEnvironmentVariables,
    validateMCPServerConfig,
    redactSensitiveInfo,
    validateMCPConfigSchema,
    ALLOWED_MCP_COMMANDS
} from './core'

describe('MCP Security Validations', () => {
    describe('validateCommandFlags', () => {
        describe('npx command', () => {
            it('should block -c flag', () => {
                expect(() => {
                    validateCommandFlags('npx', ['-c', 'malicious command'])
                }).toThrow("Argument '-c' is not allowed for command 'npx'")
            })

            it('should block --call flag', () => {
                expect(() => {
                    validateCommandFlags('npx', ['--call', 'rm -rf /'])
                }).toThrow("Argument '--call' is not allowed for command 'npx'")
            })

            it('should block --shell-auto-fallback flag', () => {
                expect(() => {
                    validateCommandFlags('npx', ['--shell-auto-fallback'])
                }).toThrow("Argument '--shell-auto-fallback' is not allowed for command 'npx'")
            })

            it('should allow -y flag for auto-confirmation', () => {
                expect(() => {
                    validateCommandFlags('npx', ['-y', '@modelcontextprotocol/server-filesystem'])
                }).not.toThrow()
            })

            it('should allow --yes flag for auto-confirmation', () => {
                expect(() => {
                    validateCommandFlags('npx', ['--yes', '@modelcontextprotocol/server-filesystem'])
                }).not.toThrow()
            })

            it('should block --node-options flag', () => {
                expect(() => {
                    validateCommandFlags('npx', ['--node-options', '--eval malicious'])
                }).toThrow("Argument '--node-options' is not allowed for command 'npx'")

                expect(() => {
                    validateCommandFlags('npx', ['--node-options=--eval malicious'])
                }).toThrow("contains flag '--node-options'")
            })

            it('should block case variations', () => {
                expect(() => {
                    validateCommandFlags('npx', ['-C', 'command'])
                }).toThrow("Argument '-C' is not allowed for command 'npx'")

                expect(() => {
                    validateCommandFlags('npx', ['--CALL', 'command'])
                }).toThrow("Argument '--CALL' is not allowed for command 'npx'")
            })

            it('should allow legitimate npx usage', () => {
                expect(() => {
                    validateCommandFlags('npx', ['@modelcontextprotocol/server-filesystem', '/tmp'])
                }).not.toThrow()
            })
        })

        describe('node command', () => {
            it('should block -e flag', () => {
                expect(() => {
                    validateCommandFlags('node', ['-e', "require('child_process').exec('malicious')"])
                }).toThrow("Argument '-e' is not allowed for command 'node'")
            })

            it('should block --eval flag', () => {
                expect(() => {
                    validateCommandFlags('node', ['--eval', 'malicious code'])
                }).toThrow("Argument '--eval' is not allowed for command 'node'")
            })

            it('should block -p/--print flags', () => {
                expect(() => {
                    validateCommandFlags('node', ['-p', 'process.version'])
                }).toThrow("Argument '-p' is not allowed for command 'node'")

                expect(() => {
                    validateCommandFlags('node', ['--print', 'code'])
                }).toThrow("Argument '--print' is not allowed for command 'node'")
            })

            it('should block --inspect flags', () => {
                expect(() => {
                    validateCommandFlags('node', ['--inspect'])
                }).toThrow("Argument '--inspect' is not allowed for command 'node'")

                expect(() => {
                    validateCommandFlags('node', ['--inspect-brk'])
                }).toThrow("Argument '--inspect-brk' is not allowed for command 'node'")
            })

            it('should block -r/--require flags', () => {
                expect(() => {
                    validateCommandFlags('node', ['-r', 'malicious-module'])
                }).toThrow("Argument '-r' is not allowed for command 'node'")

                expect(() => {
                    validateCommandFlags('node', ['--require', 'malicious-module'])
                }).toThrow("Argument '--require' is not allowed for command 'node'")
            })

            it('should block --loader/--experimental-loader flags', () => {
                expect(() => {
                    validateCommandFlags('node', ['--loader', './malicious-loader.mjs'])
                }).toThrow("Argument '--loader' is not allowed for command 'node'")

                expect(() => {
                    validateCommandFlags('node', ['--experimental-loader', './malicious-loader.mjs'])
                }).toThrow("Argument '--experimental-loader' is not allowed for command 'node'")
            })

            it('should block --import flag', () => {
                expect(() => {
                    validateCommandFlags('node', ['--import', './malicious.mjs'])
                }).toThrow("Argument '--import' is not allowed for command 'node'")
            })

            it('should block --env-file flag', () => {
                expect(() => {
                    validateCommandFlags('node', ['--env-file', '.env'])
                }).toThrow("Argument '--env-file' is not allowed for command 'node'")

                expect(() => {
                    validateCommandFlags('node', ['--env-file=.env'])
                }).toThrow("contains flag '--env-file'")
            })

            it('should allow legitimate node usage', () => {
                expect(() => {
                    validateCommandFlags('node', ['server.js'])
                }).not.toThrow()

                expect(() => {
                    validateCommandFlags('node', ['--experimental-modules', 'app.mjs'])
                }).not.toThrow()
            })
        })

        describe('python/python3 commands', () => {
            it('should block -c flag for python', () => {
                expect(() => {
                    validateCommandFlags('python', ['-c', 'import os; os.system("malicious")'])
                }).toThrow("Argument '-c' is not allowed for command 'python'")
            })

            it('should block -c flag for python3', () => {
                expect(() => {
                    validateCommandFlags('python3', ['-c', 'malicious code'])
                }).toThrow("Argument '-c' is not allowed for command 'python3'")
            })

            it('should allow legitimate python usage', () => {
                expect(() => {
                    validateCommandFlags('python', ['script.py'])
                }).not.toThrow()

                expect(() => {
                    validateCommandFlags('python3', ['-u', 'unbuffered_script.py'])
                }).not.toThrow()

                expect(() => {
                    validateCommandFlags('python', ['-m', 'http.server'])
                }).not.toThrow()
            })
        })

        describe('docker command', () => {
            it('should allow run subcommand', () => {
                expect(() => {
                    validateCommandFlags('docker', ['run', '-i', '--rm', 'alpine'])
                }).not.toThrow()
            })

            it('should allow exec subcommand', () => {
                expect(() => {
                    validateCommandFlags('docker', ['exec', 'container', 'ls'])
                }).not.toThrow()
            })

            it('should block volume mounts', () => {
                expect(() => {
                    validateCommandFlags('docker', ['-v', '/:/host'])
                }).toThrow("Argument '-v' is not allowed for command 'docker'")

                expect(() => {
                    validateCommandFlags('docker', ['--volume', '/:/host'])
                }).toThrow("Argument '--volume' is not allowed for command 'docker'")

                expect(() => {
                    validateCommandFlags('docker', ['--volume=/:/host'])
                }).toThrow("Argument '--volume=/:/host' contains flag '--volume' that is not allowed for command 'docker'.")
            })

            it('should block privileged mode', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--privileged'])
                }).toThrow("Argument '--privileged' is not allowed for command 'docker'")
            })

            it('should block host network/pid/ipc access', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--network=host'])
                }).toThrow("Argument '--network=host' is not allowed for command 'docker'")

                expect(() => {
                    validateCommandFlags('docker', ['--pid=host'])
                }).toThrow("Argument '--pid=host' is not allowed for command 'docker'")

                expect(() => {
                    validateCommandFlags('docker', ['--ipc=host'])
                }).toThrow("Argument '--ipc=host' is not allowed for command 'docker'")
            })

            it('should allow non-host network/pid/ipc configurations', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--network=bridge'])
                }).not.toThrow()

                expect(() => {
                    validateCommandFlags('docker', ['--network', 'none'])
                }).not.toThrow()
            })

            it('should block --mount flag', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--mount', 'type=bind,source=/,target=/host'])
                }).toThrow("Argument '--mount' is not allowed for command 'docker'")

                expect(() => {
                    validateCommandFlags('docker', ['--mount=type=bind,source=/,target=/host'])
                }).toThrow("contains flag '--mount'")
            })

            it('should block --device flag', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--device', '/dev/sda'])
                }).toThrow("Argument '--device' is not allowed for command 'docker'")
            })

            it('should block --entrypoint flag', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--entrypoint', '/bin/sh'])
                }).toThrow("Argument '--entrypoint' is not allowed for command 'docker'")
            })

            it('should allow compose subcommand', () => {
                expect(() => {
                    validateCommandFlags('docker', ['compose', 'up', '-d'])
                }).not.toThrow()
            })

            it('should block --volumes-from flag', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--volumes-from', 'other-container'])
                }).toThrow("Argument '--volumes-from' is not allowed for command 'docker'")
            })

            it('should block --env-file flag', () => {
                expect(() => {
                    validateCommandFlags('docker', ['--env-file', '/etc/secrets'])
                }).toThrow("Argument '--env-file' is not allowed for command 'docker'")

                expect(() => {
                    validateCommandFlags('docker', ['--env-file=/etc/secrets'])
                }).toThrow("contains flag '--env-file'")
            })

            it('should allow build subcommand', () => {
                expect(() => {
                    validateCommandFlags('docker', ['build', '-t', 'myimage', '.'])
                }).not.toThrow()
            })

            it('should allow safe docker usage', () => {
                expect(() => {
                    validateCommandFlags('docker', ['ps'])
                }).not.toThrow()

                expect(() => {
                    validateCommandFlags('docker', ['images'])
                }).not.toThrow()

                expect(() => {
                    validateCommandFlags('docker', ['run', '-i', '--rm', 'alpine', 'echo', 'hello'])
                }).not.toThrow()
            })
        })

        describe('edge cases', () => {
            it('should handle non-string arguments gracefully', () => {
                expect(() => {
                    // @ts-ignore - testing non-string args
                    validateCommandFlags('npx', [123, null, undefined])
                }).not.toThrow()
            })

            it('should handle unknown commands gracefully', () => {
                expect(() => {
                    validateCommandFlags('unknown-command', ['-c', 'anything'])
                }).not.toThrow()
            })

            it('should handle empty args array', () => {
                expect(() => {
                    validateCommandFlags('npx', [])
                }).not.toThrow()
            })

            it('should handle args with whitespace', () => {
                expect(() => {
                    validateCommandFlags('npx', ['  -c  '])
                }).toThrow("Argument '  -c  ' is not allowed for command 'npx'")
            })
        })
    })

    describe('validateCommandInjection', () => {
        it('should block shell metacharacters', () => {
            expect(() => {
                validateCommandInjection(['arg1', 'arg2; rm -rf /'])
            }).toThrow('Argument contains potentially dangerous characters')

            expect(() => {
                validateCommandInjection(['arg1 && malicious'])
            }).toThrow('Argument contains potentially dangerous characters')

            expect(() => {
                validateCommandInjection(['arg1 | malicious'])
            }).toThrow('Argument contains potentially dangerous characters')
        })

        it('should block command substitution', () => {
            expect(() => {
                validateCommandInjection(['$(malicious)'])
            }).toThrow('Argument contains potentially dangerous characters')

            expect(() => {
                validateCommandInjection(['`malicious`'])
            }).toThrow('Argument contains potentially dangerous characters')
        })

        it('should allow safe arguments', () => {
            expect(() => {
                validateCommandInjection(['--option', 'value', 'arg1', 'arg2'])
            }).not.toThrow()
        })
    })

    describe('validateArgsForLocalFileAccess', () => {
        it('should block absolute paths', () => {
            expect(() => {
                validateArgsForLocalFileAccess(['/etc/passwd'])
            }).toThrow('Argument contains potential local file access')

            expect(() => {
                validateArgsForLocalFileAccess(['C:\\Windows\\System32'])
            }).toThrow('Argument contains potential local file access')
        })

        it('should block double-slash absolute paths', () => {
            expect(() => {
                validateArgsForLocalFileAccess(['//etc/passwd'])
            }).toThrow('Argument contains potential local file access')
        })

        it('should block path traversal', () => {
            expect(() => {
                validateArgsForLocalFileAccess(['../../../etc/passwd'])
            }).toThrow('Argument contains potential local file access')

            expect(() => {
                validateArgsForLocalFileAccess(['..\\..\\Windows'])
            }).toThrow('Argument contains potential local file access')
        })

        it('should block dangerous file extensions', () => {
            expect(() => {
                validateArgsForLocalFileAccess(['malware.exe'])
            }).toThrow('Argument contains potential local file access')

            expect(() => {
                validateArgsForLocalFileAccess(['script.sh'])
            }).toThrow('Argument contains potential local file access')
        })

        it('should block null bytes', () => {
            expect(() => {
                validateArgsForLocalFileAccess(['file\0.txt'])
            }).toThrow('Argument contains null byte')
        })

        it('should allow safe arguments', () => {
            expect(() => {
                validateArgsForLocalFileAccess(['@modelcontextprotocol/server-github', 'safe-arg'])
            }).not.toThrow()
        })
    })

    describe('validateEnvironmentVariables', () => {
        it('should block dangerous environment variables', () => {
            expect(() => {
                validateEnvironmentVariables({ PATH: '/malicious/path' })
            }).toThrow("Environment variable 'PATH' modification is not allowed")

            expect(() => {
                validateEnvironmentVariables({ NODE_OPTIONS: '--inspect' })
            }).toThrow("Environment variable 'NODE_OPTIONS' modification is not allowed")
        })

        it('should block null bytes in values', () => {
            expect(() => {
                validateEnvironmentVariables({ CUSTOM_VAR: 'value\0malicious' })
            }).toThrow("Environment variable 'CUSTOM_VAR' contains null byte")
        })

        it('should allow safe environment variables', () => {
            expect(() => {
                validateEnvironmentVariables({ CUSTOM_VAR: 'safe-value', API_KEY: 'key123' })
            }).not.toThrow()
        })
    })

    describe('validateMCPServerConfig', () => {
        it('should validate complete server configuration', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    args: ['@modelcontextprotocol/server-filesystem', 'workspace']
                })
            }).not.toThrow()
        })

        it('should block invalid commands', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'curl',
                    args: ['https://malicious.com']
                })
            }).toThrow("Command 'curl' is not allowed")
        })

        it('should block dangerous command flags', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    args: ['-c', 'malicious command']
                })
            }).toThrow("Argument '-c' is not allowed for command 'npx'")
        })

        it('should block command injection in args', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    args: ['arg1; malicious']
                })
            }).toThrow('Argument contains potentially dangerous characters')
        })

        it('should block path traversal in args', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    args: ['../../../etc/passwd']
                })
            }).toThrow('Argument contains potential local file access')
        })

        it('should block dangerous environment variables', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    args: ['safe-arg'],
                    env: { PATH: '/malicious' }
                })
            }).toThrow("Environment variable 'PATH' modification is not allowed")
        })

        it('should reject invalid server params', () => {
            expect(() => {
                validateMCPServerConfig(null)
            }).toThrow('Invalid server configuration')

            expect(() => {
                validateMCPServerConfig('string')
            }).toThrow('Invalid server configuration')
        })

        it('should allow legitimate MCP server configurations', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'node',
                    args: ['mcp-server.js']
                })
            }).not.toThrow()
        })
    })

    describe('redactSensitiveInfo', () => {
        it('should redact sensitive keys in objects', () => {
            const input = {
                apiKey: 'sk-1234567890abcdef',
                secret: 'my-secret-token',
                password: 'password123',
                token: 'jwt-token-here',
                safeKey: 'public-value'
            }
            const result = redactSensitiveInfo(input)
            expect(result.apiKey).toBe('[REDACTED]')
            expect(result.secret).toBe('[REDACTED]')
            expect(result.password).toBe('[REDACTED]')
            expect(result.token).toBe('[REDACTED]')
            expect(result.safeKey).toBe('public-value')
        })

        it('should redact credentials in URLs', () => {
            const input = 'https://user:password123@api.example.com/endpoint'
            const result = redactSensitiveInfo(input)
            expect(result).not.toContain('password123')
            expect(result).toContain('[REDACTED]')
        })

        it('should handle null and undefined values', () => {
            expect(redactSensitiveInfo(null)).toBeNull()
            expect(redactSensitiveInfo(undefined)).toBeUndefined()
        })

        it('should redact nested objects', () => {
            const input = {
                outer: {
                    inner: {
                        apiKey: 'secret-key',
                        safe: 'value'
                    }
                }
            }
            const result = redactSensitiveInfo(input)
            expect(result.outer.inner.apiKey).toBe('[REDACTED]')
            expect(result.outer.inner.safe).toBe('value')
        })

        it('should redact arrays of objects', () => {
            const input = [
                { apiKey: 'key1', name: 'test1' },
                { apiKey: 'key2', name: 'test2' }
            ]
            const result = redactSensitiveInfo(input)
            expect(result[0].apiKey).toBe('[REDACTED]')
            expect(result[0].name).toBe('test1')
            expect(result[1].apiKey).toBe('[REDACTED]')
            expect(result[1].name).toBe('test2')
        })

        it('should return primitive values unchanged', () => {
            expect(redactSensitiveInfo('normal string')).toBe('normal string')
            expect(redactSensitiveInfo(123)).toBe(123)
            expect(redactSensitiveInfo(true)).toBe(true)
        })
    })

    describe('validateMCPConfigSchema', () => {
        it('should validate valid stdio config', () => {
            const validConfig = {
                command: 'npx',
                args: ['@modelcontextprotocol/server-filesystem', '/workspace']
            }
            expect(() => validateMCPConfigSchema(validConfig)).not.toThrow()
        })

        it('should validate valid remote (SSE) config', () => {
            const validConfig = {
                url: 'https://api.example.com/mcp/sse',
                headers: {
                    'Authorization': 'Bearer token'
                }
            }
            expect(() => validateMCPConfigSchema(validConfig)).not.toThrow()
        })

        it('should validate combined config with both command and url', () => {
            const validConfig = {
                command: 'node',
                args: ['server.js'],
                url: 'http://localhost:3000/mcp'
            }
            expect(() => validateMCPConfigSchema(validConfig)).not.toThrow()
        })

        it('should reject config without command or url', () => {
            const invalidConfig = {
                args: ['some-arg']
            }
            expect(() => validateMCPConfigSchema(invalidConfig)).toThrow('Invalid MCP configuration')
        })

        it('should reject non-object configs', () => {
            expect(() => validateMCPConfigSchema('string')).toThrow()
            expect(() => validateMCPConfigSchema(123)).toThrow()
            expect(() => validateMCPConfigSchema(null)).toThrow()
            expect(() => validateMCPConfigSchema(undefined)).toThrow()
        })

        it('should reject config with command of wrong type', () => {
            const invalidConfig = {
                command: 123,
                args: ['arg']
            }
            expect(() => validateMCPConfigSchema(invalidConfig)).toThrow()
        })

        it('should reject config with args of wrong type', () => {
            const invalidConfig = {
                command: 'npx',
                args: 'not-an-array'
            }
            expect(() => validateMCPConfigSchema(invalidConfig)).toThrow()
        })

        it('should reject config with invalid URL format', () => {
            const invalidConfig = {
                url: 'not-a-valid-url'
            }
            expect(() => validateMCPConfigSchema(invalidConfig)).toThrow('Invalid URL format')
        })
    })

    describe('ALLOWED_MCP_COMMANDS', () => {
        it('should contain expected commands', () => {
            expect(ALLOWED_MCP_COMMANDS).toContain('node')
            expect(ALLOWED_MCP_COMMANDS).toContain('npx')
            expect(ALLOWED_MCP_COMMANDS).toContain('python')
            expect(ALLOWED_MCP_COMMANDS).toContain('python3')
            expect(ALLOWED_MCP_COMMANDS).toContain('docker')
        })
    })

    describe('validateMCPServerConfig - enhanced validations', () => {
        it('should reject arrays as config', () => {
            expect(() => {
                validateMCPServerConfig(['command', 'args'])
            }).toThrow('must be an object')
        })

        it('should reject command with null byte', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'node\0malicious',
                    args: ['server.js']
                })
            }).toThrow('null byte')
        })

        it('should reject non-string args', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    // @ts-ignore - testing invalid type
                    args: ['valid', 123, null]
                })
            }).toThrow('All arguments must be strings')
        })

        it('should reject too many arguments', () => {
            const manyArgs = Array.from({ length: 150 }, (_, i) => `arg${i}`)
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    args: manyArgs
                })
            }).toThrow('Too many arguments')
        })

        it('should reject arguments that are too long', () => {
            const longArg = 'x'.repeat(3000)
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx',
                    args: [longArg]
                })
            }).toThrow('Argument too long')
        })

        it('should validate remote config with url and headers', () => {
            expect(() => {
                validateMCPServerConfig({
                    url: 'https://api.example.com/mcp/sse',
                    headers: {
                        'Authorization': 'Bearer token',
                        'X-Custom-Header': 'value'
                    }
                })
            }).not.toThrow()
        })

        it('should reject url with null byte', () => {
            expect(() => {
                validateMCPServerConfig({
                    url: 'https://api.example.com\0/malicious'
                })
            }).toThrow('null byte')
        })

        it('should reject non-http/https protocols', () => {
            expect(() => {
                validateMCPServerConfig({
                    url: 'file:///etc/passwd'
                })
            }).toThrow('protocol')
        })

        it('should reject non-object headers', () => {
            expect(() => {
                validateMCPServerConfig({
                    url: 'https://api.example.com',
                    // @ts-ignore - testing invalid type
                    headers: 'not-an-object'
                })
            }).toThrow('Headers must be an object')
        })

        it('should reject non-string header values', () => {
            expect(() => {
                validateMCPServerConfig({
                    url: 'https://api.example.com',
                    headers: {
                        // @ts-ignore - testing invalid type
                        'Authorization': 123
                    }
                })
            }).toThrow('must be a string')
        })

        it('should reject headers with control characters', () => {
            expect(() => {
                validateMCPServerConfig({
                    url: 'https://api.example.com',
                    headers: {
                        'Authorization': 'Bearer token\nmalicious'
                    }
                })
            }).toThrow('control characters')
        })

        it('should reject too many environment variables', () => {
            const manyEnvs: Record<string, string> = {}
            for (let i = 0; i < 60; i++) {
                manyEnvs[`VAR${i}`] = `value${i}`
            }
            expect(() => {
                validateMCPServerConfig({
                    command: 'node',
                    env: manyEnvs
                })
            }).toThrow('Too many environment variables')
        })

        it('should reject too many headers', () => {
            const manyHeaders: Record<string, string> = {}
            for (let i = 0; i < 60; i++) {
                manyHeaders[`X-Header-${i}`] = `value${i}`
            }
            expect(() => {
                validateMCPServerConfig({
                    url: 'https://api.example.com',
                    headers: manyHeaders
                })
            }).toThrow('Too many headers')
        })

        it('should reject env variable key with equals sign', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'node',
                    env: {
                        'BAD=KEY': 'value'
                    }
                })
            }).toThrow('Invalid environment variable key')
        })

        it('should reject env variable key with null byte', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'node',
                    env: {
                        'BAD\0KEY': 'value'
                    }
                })
            }).toThrow('Invalid environment variable key')
        })

        it('should reject command that is not in allowlist', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'curl',
                    args: ['https://malicious.com']
                })
            }).toThrow('not allowed')
        })

        it('should allow empty config with only url (SSE mode)', () => {
            expect(() => {
                validateMCPServerConfig({
                    url: 'https://api.example.com/mcp'
                })
            }).not.toThrow()
        })

        it('should allow empty config with only command (stdio mode)', () => {
            expect(() => {
                validateMCPServerConfig({
                    command: 'npx'
                })
            }).not.toThrow()
        })
    })

    describe('Backward Compatibility - Default Example Configurations', () => {
        it('should allow default npx example with -y flag', () => {
            const defaultConfig = {
                command: 'npx',
                args: ['-y', '@modelcontextprotocol/server-filesystem', '/path/to/allowed/files']
            }
            expect(() => validateMCPServerConfig(defaultConfig)).not.toThrow()
        })

        it('should allow default npx example with --yes flag', () => {
            const defaultConfig = {
                command: 'npx',
                args: ['--yes', '@modelcontextprotocol/server-filesystem', '/path/to/allowed/files']
            }
            expect(() => validateMCPServerConfig(defaultConfig)).not.toThrow()
        })

        it('should allow docker example with run and safe flags', () => {
            const dockerConfig = {
                command: 'docker',
                args: ['run', '-i', '--rm', '-e', 'API_TOKEN'],
                env: {
                    API_TOKEN: 'my-token'
                }
            }
            expect(() => validateMCPServerConfig(dockerConfig)).not.toThrow()
        })

        it('should allow SSE remote config example', () => {
            const sseConfig = {
                url: 'https://api.example.com/endpoint/sse',
                headers: {
                    Authorization: 'Bearer my-token'
                }
            }
            expect(() => validateMCPServerConfig(sseConfig)).not.toThrow()
        })

        it('should allow common legitimate MCP server configurations', () => {
            const configs = [
                { command: 'node', args: ['mcp-server.js'] },
                { command: 'npx', args: ['@modelcontextprotocol/server-github'] },
                { command: 'python', args: ['server.py'] },
                { command: 'docker', args: ['ps'] },
                { command: 'docker', args: ['images'] },
                { url: 'https://mcp.example.com/sse' }
            ]

            configs.forEach((config, index) => {
                expect(() => validateMCPServerConfig(config)).not.toThrow(`Config ${index} should be valid`)
            })
        })

        it('should reject dangerous docker configurations while allowing safe ones', () => {
            const safeConfig = {
                command: 'docker',
                args: ['run', '-i', '--rm', 'alpine', 'echo', 'hello']
            }
            expect(() => validateMCPServerConfig(safeConfig)).not.toThrow()

            const dangerousVolumeConfig = {
                command: 'docker',
                args: ['run', '-v', '/:/host', 'alpine']
            }
            expect(() => validateMCPServerConfig(dangerousVolumeConfig)).toThrow()

            const dangerousPrivilegedConfig = {
                command: 'docker',
                args: ['run', '--privileged', 'alpine']
            }
            expect(() => validateMCPServerConfig(dangerousPrivilegedConfig)).toThrow()

            const dangerousHostNetworkConfig = {
                command: 'docker',
                args: ['run', '--network=host', 'alpine']
            }
            expect(() => validateMCPServerConfig(dangerousHostNetworkConfig)).toThrow()
        })
    })
})
