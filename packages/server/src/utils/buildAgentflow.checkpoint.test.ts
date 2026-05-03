import { generateHash, calculateInputHash, calculateConfigHash, buildCheckpointData, findCheckpointToRecover, isObjectNotEmpty } from './buildAgentflow'
import { IncomingAgentflowInput, IReactFlowNode, IAgentflowExecutedData, ICheckpointData, IExecution } from '../Interface'

describe('checkpoint recovery utilities', () => {
    describe('generateHash', () => {
        it('should generate consistent hash for same input', () => {
            const data = { key: 'value', num: 123 }
            const hash1 = generateHash(data)
            const hash2 = generateHash(data)
            expect(hash1).toBe(hash2)
            expect(hash1).toMatch(/^[a-f0-9]{64}$/)
        })

        it('should generate different hash for different input', () => {
            const data1 = { key: 'value1' }
            const data2 = { key: 'value2' }
            expect(generateHash(data1)).not.toBe(generateHash(data2))
        })

        it('should handle string input', () => {
            const hash = generateHash('test string')
            expect(hash).toMatch(/^[a-f0-9]{64}$/)
        })
    })

    describe('calculateInputHash', () => {
        it('should generate same hash for same input', () => {
            const input1: IncomingAgentflowInput = {
                question: 'Hello',
                form: undefined,
                overrideConfig: { someKey: 'someValue' },
                history: undefined
            }
            const input2: IncomingAgentflowInput = {
                question: 'Hello',
                form: undefined,
                overrideConfig: { someKey: 'someValue' },
                history: undefined
            }
            expect(calculateInputHash(input1)).toBe(calculateInputHash(input2))
        })

        it('should generate different hash for different question', () => {
            const input1: IncomingAgentflowInput = { question: 'Hello' }
            const input2: IncomingAgentflowInput = { question: 'World' }
            expect(calculateInputHash(input1)).not.toBe(calculateInputHash(input2))
        })

        it('should generate different hash for different form', () => {
            const input1: IncomingAgentflowInput = { question: 'Hi', form: { name: 'John' } }
            const input2: IncomingAgentflowInput = { question: 'Hi', form: { name: 'Jane' } }
            expect(calculateInputHash(input1)).not.toBe(calculateInputHash(input2))
        })

        it('should ignore sessionId and chatId in overrideConfig', () => {
            const input1: IncomingAgentflowInput = {
                question: 'Hi',
                overrideConfig: { sessionId: 'session1', chatId: 'chat1', otherKey: 'value' }
            }
            const input2: IncomingAgentflowInput = {
                question: 'Hi',
                overrideConfig: { sessionId: 'session2', chatId: 'chat2', otherKey: 'value' }
            }
            expect(calculateInputHash(input1)).toBe(calculateInputHash(input2))
        })

        it('should consider other keys in overrideConfig', () => {
            const input1: IncomingAgentflowInput = {
                question: 'Hi',
                overrideConfig: { someParam: 'value1' }
            }
            const input2: IncomingAgentflowInput = {
                question: 'Hi',
                overrideConfig: { someParam: 'value2' }
            }
            expect(calculateInputHash(input1)).not.toBe(calculateInputHash(input2))
        })
    })

    describe('calculateConfigHash', () => {
        const createNode = (id: string, name: string, inputs: Record<string, any> = {}): IReactFlowNode => ({
            id,
            position: { x: 0, y: 0 },
            type: 'test',
            data: {
                id,
                name,
                label: name,
                version: 1,
                inputAnchors: [],
                outputAnchors: [],
                inputParams: [],
                inputs,
                baseClasses: []
            },
            positionAbsolute: { x: 0, y: 0 },
            z: 0,
            handleBounds: { source: null, target: null },
            width: 0,
            height: 0,
            selected: false,
            dragging: false
        })

        it('should generate same hash for same nodes', () => {
            const nodes1 = [
                createNode('node1', 'startAgentflow', { inputType: 'chat' }),
                createNode('node2', 'llmAgentflow', { model: 'gpt-4' })
            ]
            const nodes2 = [
                createNode('node1', 'startAgentflow', { inputType: 'chat' }),
                createNode('node2', 'llmAgentflow', { model: 'gpt-4' })
            ]
            expect(calculateConfigHash(nodes1)).toBe(calculateConfigHash(nodes2))
        })

        it('should generate different hash for different inputs', () => {
            const nodes1 = [createNode('node1', 'llmAgentflow', { model: 'gpt-4' })]
            const nodes2 = [createNode('node1', 'llmAgentflow', { model: 'gpt-3.5' })]
            expect(calculateConfigHash(nodes1)).not.toBe(calculateConfigHash(nodes2))
        })

        it('should mask sensitive fields like apiKey', () => {
            const nodes1 = [createNode('node1', 'toolAgentflow', { apiKey: 'secret-key-1' })]
            const nodes2 = [createNode('node1', 'toolAgentflow', { apiKey: 'secret-key-2' })]
            expect(calculateConfigHash(nodes1)).toBe(calculateConfigHash(nodes2))
        })

        it('should mask other sensitive fields', () => {
            const sensitiveKeys = ['apiKey', 'secret', 'password', 'token', 'credential', 'privateKey']
            for (const key of sensitiveKeys) {
                const nodes1 = [createNode('node1', 'test', { [key]: 'value1' })]
                const nodes2 = [createNode('node1', 'test', { [key]: 'value2' })]
                expect(calculateConfigHash(nodes1)).toBe(calculateConfigHash(nodes2))
            }
        })

        it('should ignore node order', () => {
            const nodes1 = [
                createNode('node2', 'llmAgentflow'),
                createNode('node1', 'startAgentflow')
            ]
            const nodes2 = [
                createNode('node1', 'startAgentflow'),
                createNode('node2', 'llmAgentflow')
            ]
            expect(calculateConfigHash(nodes1)).toBe(calculateConfigHash(nodes2))
        })
    })

    describe('buildCheckpointData', () => {
        const successfulNodes: IAgentflowExecutedData[] = [
            {
                nodeId: 'node1',
                nodeLabel: 'Start',
                data: { id: 'node1', name: 'startAgentflow', output: { question: 'Hello' } },
                previousNodeIds: [],
                status: 'FINISHED'
            },
            {
                nodeId: 'node2',
                nodeLabel: 'LLM',
                data: { id: 'node2', name: 'llmAgentflow', output: { content: 'Response' } },
                previousNodeIds: ['node1'],
                status: 'FINISHED'
            }
        ]

        it('should build checkpoint data correctly', () => {
            const checkpoint = buildCheckpointData(
                'node3',
                'Failed Node',
                'API call failed',
                successfulNodes,
                'input-hash-123',
                'config-hash-456',
                'session-1',
                'flow-1',
                'workspace-1'
            )

            expect(checkpoint.failedNodeId).toBe('node3')
            expect(checkpoint.failedNodeLabel).toBe('Failed Node')
            expect(checkpoint.failureReason).toBe('API call failed')
            expect(checkpoint.successfulNodes).toEqual(successfulNodes)
            expect(checkpoint.inputHash).toBe('input-hash-123')
            expect(checkpoint.configHash).toBe('config-hash-456')
            expect(checkpoint.sessionId).toBe('session-1')
            expect(checkpoint.agentflowId).toBe('flow-1')
            expect(checkpoint.workspaceId).toBe('workspace-1')
            expect(checkpoint.failedAt).toBeInstanceOf(Date)
        })

        it('should deep clone successful nodes', () => {
            const originalNodes = [...successfulNodes]
            const checkpoint = buildCheckpointData(
                'node3',
                'Failed',
                'Error',
                originalNodes,
                'hash',
                'hash',
                'session',
                'flow',
                'workspace'
            )

            expect(checkpoint.successfulNodes).not.toBe(originalNodes)
            expect(checkpoint.successfulNodes).toEqual(originalNodes)
        })
    })

    describe('findCheckpointToRecover', () => {
        const createExecution = (
            id: string,
            state: string,
            sessionId: string,
            agentflowId: string,
            workspaceId: string,
            executionData: any[]
        ): any => ({
            id,
            state,
            sessionId,
            agentflowId,
            workspaceId,
            executionData: JSON.stringify(executionData),
            createdDate: new Date(),
            updatedDate: new Date(),
            stoppedDate: new Date()
        })

        const createCheckpointExecution = (
            id: string,
            sessionId: string,
            agentflowId: string,
            workspaceId: string,
            inputHash: string,
            configHash: string,
            error: string = 'Some error'
        ) => {
            const successfulNodes: IAgentflowExecutedData[] = [
                {
                    nodeId: 'node1',
                    nodeLabel: 'Start',
                    data: { id: 'node1', name: 'startAgentflow', output: {} },
                    previousNodeIds: [],
                    status: 'FINISHED'
                }
            ]

            const checkpointData: ICheckpointData = {
                failedNodeId: 'node2',
                failedNodeLabel: 'LLM',
                failureReason: error,
                failedAt: new Date(),
                successfulNodes,
                inputHash,
                configHash,
                sessionId,
                agentflowId,
                workspaceId
            }

            const executionData = [
                ...successfulNodes,
                {
                    nodeId: 'node2',
                    nodeLabel: 'LLM',
                    data: {
                        id: 'node2',
                        name: 'llmAgentflow',
                        error,
                        checkpointData: JSON.stringify(checkpointData)
                    },
                    previousNodeIds: ['node1'],
                    status: 'ERROR'
                }
            ]

            return createExecution(id, 'ERROR', sessionId, agentflowId, workspaceId, executionData)
        }

        it('should find checkpoint when input and config hash match', () => {
            const executions = [
                createCheckpointExecution('exec1', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')
            ]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'session1', 'flow1', 'ws1')

            expect(result).not.toBeNull()
            expect(result?.checkpointData.failedNodeId).toBe('node2')
        })

        it('should return null when input hash does not match', () => {
            const executions = [
                createCheckpointExecution('exec1', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')
            ]

            const result = findCheckpointToRecover(executions, 'different-hash', 'hash2', 'session1', 'flow1', 'ws1')

            expect(result).toBeNull()
        })

        it('should return null when config hash does not match', () => {
            const executions = [
                createCheckpointExecution('exec1', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')
            ]

            const result = findCheckpointToRecover(executions, 'hash1', 'different-hash', 'session1', 'flow1', 'ws1')

            expect(result).toBeNull()
        })

        it('should return null when sessionId does not match', () => {
            const executions = [
                createCheckpointExecution('exec1', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')
            ]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'different-session', 'flow1', 'ws1')

            expect(result).toBeNull()
        })

        it('should return null when agentflowId does not match', () => {
            const executions = [
                createCheckpointExecution('exec1', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')
            ]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'session1', 'different-flow', 'ws1')

            expect(result).toBeNull()
        })

        it('should return null when workspaceId does not match', () => {
            const executions = [
                createCheckpointExecution('exec1', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')
            ]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'session1', 'flow1', 'different-ws')

            expect(result).toBeNull()
        })

        it('should return null when execution state is not ERROR', () => {
            const executions = [
                createExecution('exec1', 'FINISHED', 'session1', 'flow1', 'ws1', [])
            ]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'session1', 'flow1', 'ws1')

            expect(result).toBeNull()
        })

        it('should return null when no successful nodes in checkpoint', () => {
            const executionData = [
                {
                    nodeId: 'node1',
                    nodeLabel: 'Start',
                    data: {
                        id: 'node1',
                        name: 'startAgentflow',
                        error: 'Error',
                        checkpointData: JSON.stringify({
                            failedNodeId: 'node1',
                            failedNodeLabel: 'Start',
                            failureReason: 'Error',
                            failedAt: new Date(),
                            successfulNodes: [],
                            inputHash: 'hash1',
                            configHash: 'hash2',
                            sessionId: 'session1',
                            agentflowId: 'flow1',
                            workspaceId: 'ws1'
                        })
                    },
                    previousNodeIds: [],
                    status: 'ERROR'
                }
            ]

            const executions = [
                createExecution('exec1', 'ERROR', 'session1', 'flow1', 'ws1', executionData)
            ]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'session1', 'flow1', 'ws1')

            expect(result).toBeNull()
        })
    })

    describe('isObjectNotEmpty', () => {
        it('should return true for non-empty object', () => {
            expect(isObjectNotEmpty({ key: 'value' })).toBe(true)
        })

        it('should return false for empty object', () => {
            expect(isObjectNotEmpty({})).toBe(false)
        })

        it('should return false for null', () => {
            expect(isObjectNotEmpty(null)).toBe(false)
        })

        it('should return false for undefined', () => {
            expect(isObjectNotEmpty(undefined)).toBe(false)
        })

        it('should return false for array', () => {
            expect(isObjectNotEmpty([1, 2, 3])).toBe(false)
        })

        it('should return false for string', () => {
            expect(isObjectNotEmpty('test')).toBe(false)
        })

        it('should return false for number', () => {
            expect(isObjectNotEmpty(123)).toBe(false)
        })
    })
})
