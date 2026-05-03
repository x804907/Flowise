import { describe, expect, it, beforeEach } from '@jest/globals'
import { ExecutionContext } from './ExecutionContext'
import { ExecutionType } from '../Interface.Execution'

describe('ExecutionContext', () => {
    let context: ExecutionContext

    beforeEach(() => {
        context = new ExecutionContext({
            chatflowId: 'test-chatflow-id',
            chatId: 'test-chat-id',
            sessionId: 'test-session-id',
            type: ExecutionType.CHATFLOW
        })
    })

    describe('constructor', () => {
        it('should create an ExecutionContext instance', () => {
            expect(context).toBeInstanceOf(ExecutionContext)
            expect(context.executionId).toBeDefined()
            expect(context.executionId).toMatch(/^exec_/)
            expect(context.chatflowId).toBe('test-chatflow-id')
            expect(context.chatId).toBe('test-chat-id')
            expect(context.sessionId).toBe('test-session-id')
            expect(context.type).toBe(ExecutionType.CHATFLOW)
            expect(context.createdAt).toBeLessThanOrEqual(Date.now())
        })

        it('should accept optional parameters', () => {
            const abortController = new AbortController()
            const parentTrace = new ExecutionContext({
                chatflowId: 'parent-flow',
                chatId: 'parent-chat',
                sessionId: 'parent-session',
                type: ExecutionType.CHATFLOW
            })

            const childContext = new ExecutionContext({
                chatflowId: 'child-flow',
                chatId: 'child-chat',
                sessionId: 'child-session',
                type: ExecutionType.SUBFLOW,
                parentExecutionId: 'parent-exec-id',
                abortController: abortController,
                isRecursive: true,
                iterationContext: { value: 'test-value', index: 0 }
            })

            expect(childContext.parentExecutionId).toBe('parent-exec-id')
            expect(childContext.abortController).toBe(abortController)
            expect(childContext.isRecursive).toBe(true)
            expect(childContext.iterationContext).toEqual({ value: 'test-value', index: 0 })
        })

        it('should initialize cache and trace', () => {
            expect(context.cache).toBeDefined()
            expect(context.trace).toBeDefined()
            expect(context.cache.executionId).toBe(context.executionId)
            expect(context.trace.executionId).toBe(context.executionId)
        })

        it('should initialize stats with zeros', () => {
            const stats = context.stats
            expect(stats.totalDurationMs).toBe(0)
            expect(stats.nodeCount).toBe(0)
            expect(stats.llmCallCount).toBe(0)
            expect(stats.toolCallCount).toBe(0)
            expect(stats.retrieverCallCount).toBe(0)
            expect(stats.cacheHitCount).toBe(0)
            expect(stats.cacheMissCount).toBe(0)
            expect(stats.errorCount).toBe(0)
        })
    })

    describe('fromExisting', () => {
        it('should create a new context from existing context', () => {
            const parentContext = new ExecutionContext({
                chatflowId: 'parent-flow',
                chatId: 'chat-123',
                sessionId: 'session-123',
                type: ExecutionType.CHATFLOW
            })

            const childContext = ExecutionContext.fromExisting(parentContext, {
                chatflowId: 'child-flow',
                type: ExecutionType.SUBFLOW
            })

            expect(childContext.parentExecutionId).toBe(parentContext.executionId)
            expect(childContext.chatflowId).toBe('child-flow')
            expect(childContext.chatId).toBe(parentContext.chatId)
            expect(childContext.sessionId).toBe(parentContext.sessionId)
            expect(childContext.type).toBe(ExecutionType.SUBFLOW)
        })

        it('should inherit parent trace', () => {
            const parentContext = new ExecutionContext({
                chatflowId: 'parent-flow',
                chatId: 'chat-123',
                sessionId: 'session-123',
                type: ExecutionType.CHATFLOW
            })

            parentContext.trace.addEvent({ type: 'START' as any })

            const childContext = ExecutionContext.fromExisting(parentContext)

            expect(childContext.trace.parentTrace).toBe(parentContext.trace)
        })
    })

    describe('startNode, endNode, errorNode', () => {
        it('should track node start and end', () => {
            const eventId = context.startNode('node-1', 'LLM Node', 'OpenAI LLM')

            expect(eventId).toBeDefined()
            expect(context.stats.nodeCount).toBe(1)

            context.endNode(eventId, { response: 'Hello!' })

            const events = context.trace.getEvents()
            expect(events.length).toBe(1)
            expect(events[0].type).toBe('END' as any)
            expect(events[0].output).toEqual({ response: 'Hello!' })
        })

        it('should track node errors', () => {
            const eventId = context.startNode('node-1', 'Tool Node', 'Web Search')

            const testError = new Error('API call failed')
            context.errorNode(eventId, testError)

            expect(context.stats.errorCount).toBe(1)

            const events = context.trace.getEvents()
            expect(events[0].type).toBe('ERROR' as any)
            expect(events[0].error).toBe('API call failed')
        })
    })

    describe('increment methods', () => {
        it('should increment LLM call count', () => {
            context.incrementLLMCall()
            expect(context.stats.llmCallCount).toBe(1)

            context.incrementLLMCall()
            context.incrementLLMCall()
            expect(context.stats.llmCallCount).toBe(3)
        })

        it('should increment Tool call count', () => {
            context.incrementToolCall()
            context.incrementToolCall()
            expect(context.stats.toolCallCount).toBe(2)
        })

        it('should increment Retriever call count', () => {
            context.incrementRetrieverCall()
            expect(context.stats.retrieverCallCount).toBe(1)
        })

        it('should increment cache hit/miss counts', () => {
            context.incrementCacheHit()
            context.incrementCacheHit()
            context.incrementCacheMiss()

            expect(context.stats.cacheHitCount).toBe(2)
            expect(context.stats.cacheMissCount).toBe(1)
        })
    })

    describe('state management', () => {
        it('should set and get state values', () => {
            context.setState('user', { name: 'John', id: 123 })
            context.setState('isAuthenticated', true)

            expect(context.getState('user')).toEqual({ name: 'John', id: 123 })
            expect(context.getState('isAuthenticated')).toBe(true)
        })

        it('should return undefined for non-existent state keys', () => {
            expect(context.getState('nonExistent')).toBeUndefined()
        })

        it('should check if state key exists', () => {
            context.setState('hasValue', 'test')

            expect(context.hasState('hasValue')).toBe(true)
            expect(context.hasState('doesNotHave')).toBe(false)
        })
    })

    describe('getFinalStats', () => {
        it('should calculate final stats including duration', async () => {
            context.incrementLLMCall()
            context.incrementLLMCall()
            context.incrementToolCall()
            context.incrementCacheHit()
            context.incrementCacheMiss()
            context.startNode('node-1', 'Test Node', 'Test')

            await new Promise(resolve => setTimeout(resolve, 10))

            const finalStats = context.getFinalStats()

            expect(finalStats.totalDurationMs).toBeGreaterThanOrEqual(10)
            expect(finalStats.llmCallCount).toBe(2)
            expect(finalStats.toolCallCount).toBe(1)
            expect(finalStats.nodeCount).toBe(1)
            expect(finalStats.cacheHitCount).toBe(1)
            expect(finalStats.cacheMissCount).toBe(1)
        })

        it('should use cache stats for hit/miss counts', () => {
            context.cache.set('key-1', 'value-1')
            context.cache.get('key-1')
            context.cache.get('key-1')
            context.cache.get('key-2')

            const finalStats = context.getFinalStats()

            expect(finalStats.cacheHitCount).toBe(2)
            expect(finalStats.cacheMissCount).toBe(1)
        })
    })

    describe('toJSON', () => {
        it('should return JSON representation', () => {
            context = new ExecutionContext({
                chatflowId: 'flow-123',
                chatId: 'chat-456',
                sessionId: 'session-789',
                type: ExecutionType.AGENTFLOW,
                isRecursive: false,
                iterationContext: { value: 'test' }
            })

            const json = context.toJSON()

            expect(json.executionId).toBe(context.executionId)
            expect(json.chatflowId).toBe('flow-123')
            expect(json.chatId).toBe('chat-456')
            expect(json.sessionId).toBe('session-789')
            expect(json.type).toBe(ExecutionType.AGENTFLOW)
            expect(json.createdAt).toBe(context.createdAt)
            expect(json.isRecursive).toBe(false)
            expect(json.iterationContext).toEqual(['value'])
            expect(json.stats).toBeDefined()
        })
    })

    describe('integration: cache and trace together', () => {
        it('should link cache events to trace', () => {
            const cacheKey = {
                type: 'LLM' as any,
                nodeId: 'llm-node-1',
                input: 'Hello'
            }

            const generatedKey = context.cache.generateKey(cacheKey)

            context.incrementCacheMiss()
            context.trace.addCacheMiss(generatedKey, 'llm-node-1', 'OpenAI')

            context.cache.set(cacheKey, { response: 'Hi!' })

            context.incrementCacheHit()
            context.trace.addCacheHit(generatedKey, 'llm-node-1', 'OpenAI')

            const stats = context.getFinalStats()
            const events = context.trace.getEvents()

            expect(stats.cacheHitCount).toBe(1)
            expect(stats.cacheMissCount).toBe(1)
            expect(events.length).toBe(2)
            expect(events[0].type).toBe('CACHE_MISS' as any)
            expect(events[1].type).toBe('CACHE_HIT' as any)
        })

        it('should track a complete LLM call flow', () => {
            const llmNodeId = 'llm-node-1'
            const llmNodeName = 'OpenAI'
            const llmNodeLabel = 'GPT-4'
            const prompt = 'What is AI?'

            const cacheKey = {
                type: 'LLM' as any,
                nodeId: llmNodeId,
                input: prompt
            }

            const cachedResponse = context.cache.get(cacheKey)
            if (cachedResponse) {
                context.incrementCacheHit()
                context.trace.addCacheHit(context.cache.generateKey(cacheKey), llmNodeId, llmNodeName)
            } else {
                context.incrementCacheMiss()
                context.trace.addCacheMiss(context.cache.generateKey(cacheKey), llmNodeId, llmNodeName)
            }

            const eventId = context.startNode(llmNodeId, llmNodeName, llmNodeLabel)
            context.incrementLLMCall()

            const llmStartEventId = context.trace.addLLMStart(
                llmNodeId,
                llmNodeName,
                llmNodeLabel,
                prompt,
                eventId
            )

            const response = { text: 'AI stands for Artificial Intelligence...', tokens: 150 }

            context.trace.addLLMEnd(llmStartEventId, response)

            context.cache.set(cacheKey, response)

            context.endNode(eventId, response)

            const finalStats = context.getFinalStats()
            const events = context.trace.getEvents()

            expect(finalStats.nodeCount).toBe(1)
            expect(finalStats.llmCallCount).toBe(1)
            expect(finalStats.cacheMissCount).toBe(1)
            expect(events.length).toBe(4)
        })
    })

    describe('different execution types', () => {
        it('should handle CHATFLOW type', () => {
            const chatflowContext = new ExecutionContext({
                chatflowId: 'cf-1',
                chatId: 'c-1',
                sessionId: 's-1',
                type: ExecutionType.CHATFLOW
            })
            expect(chatflowContext.type).toBe(ExecutionType.CHATFLOW)
        })

        it('should handle AGENTFLOW type', () => {
            const agentflowContext = new ExecutionContext({
                chatflowId: 'af-1',
                chatId: 'c-1',
                sessionId: 's-1',
                type: ExecutionType.AGENTFLOW
            })
            expect(agentflowContext.type).toBe(ExecutionType.AGENTFLOW)
        })

        it('should handle SUBFLOW type', () => {
            const subflowContext = new ExecutionContext({
                chatflowId: 'sf-1',
                chatId: 'c-1',
                sessionId: 's-1',
                type: ExecutionType.SUBFLOW
            })
            expect(subflowContext.type).toBe(ExecutionType.SUBFLOW)
        })

        it('should handle ITERATION type', () => {
            const iterationContext = new ExecutionContext({
                chatflowId: 'it-1',
                chatId: 'c-1',
                sessionId: 's-1',
                type: ExecutionType.ITERATION
            })
            expect(iterationContext.type).toBe(ExecutionType.ITERATION)
        })

        it('should handle LOOP type', () => {
            const loopContext = new ExecutionContext({
                chatflowId: 'lp-1',
                chatId: 'c-1',
                sessionId: 's-1',
                type: ExecutionType.LOOP
            })
            expect(loopContext.type).toBe(ExecutionType.LOOP)
        })
    })
})
