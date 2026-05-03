import {
    generateHash,
    calculateInputHash,
    calculateConfigHash,
    buildCheckpointData,
    findCheckpointToRecover,
    isObjectNotEmpty,
    serializeWaitingNode,
    deserializeWaitingNode
} from './buildAgentflow'
import {
    IncomingAgentflowInput,
    IReactFlowNode,
    IAgentflowExecutedData,
    ICheckpointData,
    ICheckpointWaitingNode,
    IWaitingNode
} from '../Interface'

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

        it('should generate different hash for different uploads', () => {
            const input1: IncomingAgentflowInput = {
                question: 'Hi',
                uploads: [{ name: 'file1.txt', data: 'data1', mime: 'text/plain' }]
            }
            const input2: IncomingAgentflowInput = {
                question: 'Hi',
                uploads: [{ name: 'file2.txt', data: 'data2', mime: 'text/plain' }]
            }
            expect(calculateInputHash(input1)).not.toBe(calculateInputHash(input2))
        })

        it('should generate different hash for different history', () => {
            const input1: IncomingAgentflowInput = {
                question: 'Hi',
                history: [{ message: 'Hello', type: 'apiMessage' }]
            }
            const input2: IncomingAgentflowInput = {
                question: 'Hi',
                history: [{ message: 'World', type: 'apiMessage' }]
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

        it('should ignore stickyNoteAgentflow nodes', () => {
            const nodes1 = [
                createNode('node1', 'startAgentflow'),
                createNode('note1', 'stickyNoteAgentflow', { content: 'Note 1' })
            ]
            const nodes2 = [
                createNode('node1', 'startAgentflow'),
                createNode('note1', 'stickyNoteAgentflow', { content: 'Note 2' })
            ]
            expect(calculateConfigHash(nodes1)).toBe(calculateConfigHash(nodes2))
        })
    })

    describe('serializeWaitingNode / deserializeWaitingNode', () => {
        const createWaitingNode = (nodeId: string, receivedInputs: Record<string, any> = {}): IWaitingNode => ({
            nodeId,
            receivedInputs: new Map(Object.entries(receivedInputs)),
            expectedInputs: new Set(['node1', 'node2']),
            isConditional: true,
            conditionalGroups: new Map([
                ['group1', new Set(['node1'])],
                ['group2', new Set(['node2', 'node3'])]
            ])
        })

        it('should serialize and deserialize correctly', () => {
            const original = createWaitingNode('node1', { node1: { output: 'value1' } })
            const serialized = serializeWaitingNode(original)
            const deserialized = deserializeWaitingNode(serialized)

            expect(deserialized.nodeId).toBe(original.nodeId)
            expect(deserialized.isConditional).toBe(original.isConditional)
            expect(deserialized.receivedInputs).toEqual(original.receivedInputs)
            expect(deserialized.expectedInputs).toEqual(original.expectedInputs)
            expect(deserialized.conditionalGroups.size).toBe(original.conditionalGroups.size)
        })

        it('should convert Map to plain object for serialization', () => {
            const original = createWaitingNode('node1', { nodeA: { output: 'test' } })
            const serialized = serializeWaitingNode(original)

            expect(serialized.nodeId).toBe('node1')
            expect(typeof serialized.receivedInputs).toBe('object')
            expect(Array.isArray(serialized.receivedInputs)).toBe(false)
            expect(serialized.receivedInputs).toHaveProperty('nodeA')
            expect(serialized.expectedInputs).toEqual(['node1', 'node2'])
            expect(serialized.conditionalGroups).toHaveProperty('group1')
            expect(serialized.conditionalGroups['group1']).toEqual(['node1'])
        })

        it('should handle empty waiting node', () => {
            const original: IWaitingNode = {
                nodeId: 'empty-node',
                receivedInputs: new Map(),
                expectedInputs: new Set(),
                isConditional: false,
                conditionalGroups: new Map()
            }
            const serialized = serializeWaitingNode(original)
            const deserialized = deserializeWaitingNode(serialized)

            expect(deserialized.receivedInputs.size).toBe(0)
            expect(deserialized.expectedInputs.size).toBe(0)
            expect(deserialized.conditionalGroups.size).toBe(0)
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

        const createLoopCounts = () => new Map<string, number>([['loop-node', 3]])

        const createNodeExecutionQueue = () => [
            { nodeId: 'node3', data: { input: 'data3' }, inputs: { node2: { output: 'test' } } },
            { nodeId: 'node4', data: { input: 'data4' }, inputs: {} }
        ]

        const createWaitingNodes = () => {
            const map = new Map<string, IWaitingNode>()
            map.set('waiting-node', {
                nodeId: 'waiting-node',
                receivedInputs: new Map([['node2', { output: 'partial' }]]),
                expectedInputs: new Set(['node2', 'node3']),
                isConditional: false,
                conditionalGroups: new Map()
            })
            return map
        }

        const createAgentflowRuntime = () => ({
            state: { key: 'value', counter: 5 },
            chatHistory: [{ role: 'user', content: 'Hello' }],
            form: { name: 'Test', age: 25 }
        })

        it('should build checkpoint data with all runtime state', () => {
            const loopCounts = createLoopCounts()
            const nodeExecutionQueue = createNodeExecutionQueue()
            const waitingNodes = createWaitingNodes()
            const agentflowRuntime = createAgentflowRuntime()
            const completedNodeIds = ['node1', 'node2']

            const checkpoint = buildCheckpointData(
                'node3',
                'Failed Node',
                'API call failed',
                successfulNodes,
                'input-hash-123',
                'config-hash-456',
                'session-1',
                'flow-1',
                'workspace-1',
                loopCounts,
                nodeExecutionQueue,
                waitingNodes,
                agentflowRuntime,
                completedNodeIds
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
            expect(checkpoint.completedNodeIds).toEqual(completedNodeIds)

            expect(checkpoint.loopCounts).toEqual({ 'loop-node': 3 })
            expect(checkpoint.nodeExecutionQueue).toHaveLength(2)
            expect(checkpoint.nodeExecutionQueue[0].nodeId).toBe('node3')
            expect(checkpoint.waitingNodes).toHaveLength(1)
            expect(checkpoint.waitingNodes[0].nodeId).toBe('waiting-node')

            expect(checkpoint.agentflowRuntime.state).toEqual(agentflowRuntime.state)
            expect(checkpoint.agentflowRuntime.chatHistory).toEqual(agentflowRuntime.chatHistory)
            expect(checkpoint.agentflowRuntime.form).toEqual(agentflowRuntime.form)
        })

        it('should deep clone all data to prevent mutations', () => {
            const loopCounts = createLoopCounts()
            const nodeExecutionQueue = createNodeExecutionQueue()
            const waitingNodes = createWaitingNodes()
            const agentflowRuntime = createAgentflowRuntime()
            const completedNodeIds = ['node1']

            const checkpoint = buildCheckpointData(
                'node2',
                'Failed',
                'Error',
                successfulNodes,
                'hash',
                'hash',
                'session',
                'flow',
                'ws',
                loopCounts,
                nodeExecutionQueue,
                waitingNodes,
                agentflowRuntime,
                completedNodeIds
            )

            loopCounts.set('new-loop', 10)
            nodeExecutionQueue.push({ nodeId: 'new', data: {}, inputs: {} })
            waitingNodes.clear()
            agentflowRuntime.state.newKey = 'newValue'

            expect(checkpoint.loopCounts).not.toHaveProperty('new-loop')
            expect(checkpoint.nodeExecutionQueue).toHaveLength(2)
            expect(checkpoint.waitingNodes).toHaveLength(1)
            expect(checkpoint.agentflowRuntime.state).not.toHaveProperty('newKey')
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
                workspaceId,
                loopCounts: {},
                nodeExecutionQueue: [],
                waitingNodes: [],
                agentflowRuntime: { state: {}, chatHistory: [], form: {} },
                completedNodeIds: ['node1']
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

        it('should return null when subsequent execution was successful', () => {
            const failedExecution = createCheckpointExecution('exec1', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')
            const successfulExecution = createExecution('exec2', 'FINISHED', 'session1', 'flow1', 'ws1', [
                {
                    nodeId: 'node1',
                    nodeLabel: 'Start',
                    data: { id: 'node1', name: 'startAgentflow', output: {} },
                    previousNodeIds: [],
                    status: 'FINISHED'
                },
                {
                    nodeId: 'node2',
                    nodeLabel: 'LLM',
                    data: { id: 'node2', name: 'llmAgentflow', output: {} },
                    previousNodeIds: ['node1'],
                    status: 'FINISHED'
                }
            ])

            const executions = [successfulExecution, failedExecution]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'session1', 'flow1', 'ws1')

            expect(result).toBeNull()
        })

        it('should handle malformed execution data gracefully', () => {
            const malformedExecution: any = {
                id: 'exec1',
                state: 'ERROR',
                sessionId: 'session1',
                agentflowId: 'flow1',
                workspaceId: 'ws1',
                executionData: 'not-valid-json',
                createdDate: new Date(),
                updatedDate: new Date(),
                stoppedDate: new Date()
            }

            const validExecution = createCheckpointExecution('exec2', 'session1', 'flow1', 'ws1', 'hash1', 'hash2')

            const executions = [malformedExecution, validExecution]

            const result = findCheckpointToRecover(executions, 'hash1', 'hash2', 'session1', 'flow1', 'ws1')

            expect(result).not.toBeNull()
            expect(result?.execution.id).toBe('exec2')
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
