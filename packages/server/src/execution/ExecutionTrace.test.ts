import { describe, expect, it, beforeEach } from '@jest/globals'
import { ExecutionTrace } from './ExecutionTrace'
import { TraceEventType } from '../Interface.Execution'

describe('ExecutionTrace', () => {
    let trace: ExecutionTrace

    beforeEach(() => {
        trace = new ExecutionTrace('test-execution-id')
    })

    describe('constructor', () => {
        it('should create an ExecutionTrace instance', () => {
            expect(trace).toBeInstanceOf(ExecutionTrace)
            expect(trace.executionId).toBe('test-execution-id')
            expect(trace.events.length).toBe(0)
        })

        it('should accept parentTrace parameter', () => {
            const parentTrace = new ExecutionTrace('parent-execution-id')
            const childTrace = new ExecutionTrace('child-execution-id', parentTrace)
            expect(childTrace.parentTrace).toBe(parentTrace)
        })
    })

    describe('start and end', () => {
        it('should start and end a trace event', () => {
            const eventId = trace.start({
                nodeId: 'node-1',
                nodeName: 'LLM Node',
                nodeLabel: 'OpenAI LLM'
            })

            expect(eventId).toBeDefined()
            expect(trace.events.length).toBe(1)
            expect(trace.events[0].type).toBe(TraceEventType.START)
            expect(trace.events[0].nodeId).toBe('node-1')

            trace.end(eventId, { response: 'Hello, AI!' })

            expect(trace.events.length).toBe(1)
            expect(trace.events[0].type).toBe(TraceEventType.END)
            expect(trace.events[0].durationMs).toBeDefined()
            expect(trace.events[0].output).toEqual({ response: 'Hello, AI!' })
        })

        it('should calculate duration correctly', async () => {
            const eventId = trace.start({
                nodeId: 'node-1'
            })

            await new Promise(resolve => setTimeout(resolve, 10))

            trace.end(eventId)

            const event = trace.events[0]
            expect(event.durationMs).toBeGreaterThanOrEqual(10)
        })
    })

    describe('error', () => {
        it('should record error events', () => {
            const eventId = trace.start({
                nodeId: 'node-1',
                nodeName: 'Tool Node'
            })

            const testError = new Error('API call failed')
            testError.stack = 'Test stack trace'

            trace.error(eventId, testError)

            expect(trace.events[0].type).toBe(TraceEventType.ERROR)
            expect(trace.events[0].error).toBe('API call failed')
            expect(trace.events[0].errorStack).toBe('Test stack trace')
            expect(trace.events[0].durationMs).toBeDefined()
        })
    })

    describe('addEvent', () => {
        it('should add custom events', () => {
            const eventId = trace.addEvent({
                type: TraceEventType.LLM_START,
                nodeId: 'llm-node',
                nodeName: 'OpenAI',
                nodeLabel: 'GPT-4',
                input: 'Hello'
            })

            expect(eventId).toBeDefined()
            expect(trace.events.length).toBe(1)
            expect(trace.events[0].type).toBe(TraceEventType.LLM_START)
            expect(trace.events[0].input).toBe('Hello')
        })

        it('should generate unique event IDs', () => {
            const id1 = trace.addEvent({ type: TraceEventType.START })
            const id2 = trace.addEvent({ type: TraceEventType.END })

            expect(id1).not.toBe(id2)
        })
    })

    describe('convenience methods', () => {
        describe('LLM events', () => {
            it('should add LLM_START event', () => {
                const eventId = trace.addLLMStart(
                    'llm-node-1',
                    'OpenAI',
                    'GPT-4',
                    'Hello, world!'
                )

                expect(eventId).toBeDefined()
                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.LLM_START)
                expect(event?.input).toBe('Hello, world!')
            })

            it('should add LLM_END event', () => {
                const eventId = trace.addLLMStart(
                    'llm-node-1',
                    'OpenAI',
                    'GPT-4',
                    'Hello'
                )

                trace.addLLMEnd(eventId, { response: 'Hi there!' })

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.LLM_END)
                expect(event?.output).toEqual({ response: 'Hi there!' })
            })
        })

        describe('Tool events', () => {
            it('should add TOOL_START event', () => {
                const eventId = trace.addToolStart(
                    'tool-node-1',
                    'WebSearch',
                    'Web Search Tool',
                    'query: weather in Beijing'
                )

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.TOOL_START)
            })

            it('should add TOOL_END event', () => {
                const eventId = trace.addToolStart(
                    'tool-node-1',
                    'WebSearch',
                    'Web Search Tool',
                    'query'
                )

                trace.addToolEnd(eventId, { results: ['sunny', '25°C'] })

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.TOOL_END)
                expect(event?.output).toEqual({ results: ['sunny', '25°C'] })
            })
        })

        describe('Retriever events', () => {
            it('should add RETRIEVER_START event', () => {
                const eventId = trace.addRetrieverStart(
                    'retriever-node-1',
                    'Pinecone',
                    'Vector Store Retriever',
                    'What is machine learning?'
                )

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.RETRIEVER_START)
            })

            it('should add RETRIEVER_END event', () => {
                const eventId = trace.addRetrieverStart(
                    'retriever-node-1',
                    'Pinecone',
                    'Vector Store Retriever',
                    'query'
                )

                trace.addRetrieverEnd(eventId, [
                    { title: 'ML Guide', content: 'Machine learning is...' },
                    { title: 'AI Basics', content: 'Artificial intelligence...' }
                ])

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.RETRIEVER_END)
            })
        })

        describe('Cache events', () => {
            it('should add CACHE_HIT event', () => {
                const eventId = trace.addCacheHit('cache-key-1', 'llm-node-1', 'OpenAI')

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.CACHE_HIT)
                expect(event?.cacheKey).toBe('cache-key-1')
                expect(event?.isCacheHit).toBe(true)
            })

            it('should add CACHE_MISS event', () => {
                const eventId = trace.addCacheMiss('cache-key-2', 'tool-node-1', 'WebSearch')

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.CACHE_MISS)
                expect(event?.isCacheHit).toBe(false)
            })
        })

        describe('Subflow events', () => {
            it('should add SUBFLOW_START event', () => {
                const eventId = trace.addSubflowStart('subflow-id-123')

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.SUBFLOW_START)
                expect(event?.metadata?.subflowId).toBe('subflow-id-123')
            })

            it('should add SUBFLOW_END event', () => {
                const eventId = trace.addSubflowStart('subflow-id-123')

                trace.addSubflowEnd(eventId, { result: 'Success' })

                const event = trace.getEvent(eventId)
                expect(event?.type).toBe(TraceEventType.SUBFLOW_END)
                expect(event?.output).toEqual({ result: 'Success' })
            })
        })
    })

    describe('getEvents', () => {
        it('should return all events', () => {
            trace.addEvent({ type: TraceEventType.START })
            trace.addEvent({ type: TraceEventType.LLM_START })
            trace.addEvent({ type: TraceEventType.END })

            const events = trace.getEvents()
            expect(events.length).toBe(3)
            expect(events[0].type).toBe(TraceEventType.START)
            expect(events[1].type).toBe(TraceEventType.LLM_START)
            expect(events[2].type).toBe(TraceEventType.END)
        })

        it('should return a copy of events (immutable)', () => {
            trace.addEvent({ type: TraceEventType.START })

            const events = trace.getEvents()
            events.push({} as any)

            expect(trace.events.length).toBe(1)
        })
    })

    describe('getEvent', () => {
        it('should return event by ID', () => {
            const eventId = trace.addEvent({ type: TraceEventType.START, nodeId: 'test-node' })

            const event = trace.getEvent(eventId)
            expect(event).toBeDefined()
            expect(event?.nodeId).toBe('test-node')
        })

        it('should return undefined for non-existent ID', () => {
            const event = trace.getEvent('non-existent-id')
            expect(event).toBeUndefined()
        })
    })

    describe('getStats', () => {
        it('should return correct statistics', async () => {
            const id1 = trace.start({ nodeId: 'node-1' })
            await new Promise(resolve => setTimeout(resolve, 10))
            trace.end(id1, 'Result 1')

            const id2 = trace.start({ nodeId: 'node-2' })
            await new Promise(resolve => setTimeout(resolve, 20))
            trace.end(id2, 'Result 2')

            const id3 = trace.start({ nodeId: 'node-3' })
            trace.error(id3, new Error('Test error'))

            const stats = trace.getStats()
            expect(stats.totalEvents).toBe(3)
            expect(stats.errorEvents).toBe(1)
            expect(stats.avgDurationMs).toBeGreaterThanOrEqual(10)
            expect(stats.maxDurationMs).toBeGreaterThanOrEqual(20)
        })

        it('should handle empty events', () => {
            const stats = trace.getStats()
            expect(stats.totalEvents).toBe(0)
            expect(stats.errorEvents).toBe(0)
            expect(stats.avgDurationMs).toBe(0)
            expect(stats.maxDurationMs).toBe(0)
        })
    })

    describe('toJSON', () => {
        it('should return JSON representation', () => {
            trace.addEvent({ type: TraceEventType.START })
            trace.addEvent({ type: TraceEventType.END })

            const json = trace.toJSON()
            expect(json.executionId).toBe('test-execution-id')
            expect(json.eventCount).toBe(2)
            expect(json.events).toHaveLength(2)
            expect(json.stats).toBeDefined()
        })
    })

    describe('input/output sanitization', () => {
        it('should sanitize large strings', () => {
            const longString = 'x'.repeat(2000)
            const eventId = trace.addLLMStart(
                'llm-node',
                'OpenAI',
                'GPT-4',
                longString
            )

            const event = trace.getEvent(eventId)
            expect(event?.input).toContain('(truncated)')
            expect((event?.input as string).length).toBeLessThan(2000)
        })

        it('should sanitize sensitive keys', () => {
            const eventId = trace.addEvent({
                type: TraceEventType.LLM_START,
                input: {
                    apiKey: 'sk-1234567890',
                    secret: 'my-secret-key',
                    token: 'auth-token-123',
                    password: 'admin123',
                    prompt: 'Hello'
                }
            })

            const event = trace.getEvent(eventId)
            const input = event?.input as Record<string, string>
            expect(input?.apiKey).toBe('[REDACTED]')
            expect(input?.secret).toBe('[REDACTED]')
            expect(input?.token).toBe('[REDACTED]')
            expect(input?.password).toBe('[REDACTED]')
            expect(input?.prompt).toBe('Hello')
        })

        it('should sanitize large arrays', () => {
            const largeArray = Array.from({ length: 100 }, (_, i) => ({ id: i, value: `item-${i}` }))
            const eventId = trace.addEvent({
                type: TraceEventType.RETRIEVER_START,
                input: largeArray
            })

            const event = trace.getEvent(eventId)
            const input = event?.input as any[]
            expect(input?.length).toBeLessThan(100)
        })
    })
})
