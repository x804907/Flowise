import { describe, expect, it, beforeEach } from '@jest/globals'
import { ExecutionCache } from './ExecutionCache'
import { CacheEntryType, ICacheKey } from '../Interface.Execution'

describe('ExecutionCache', () => {
    let cache: ExecutionCache

    beforeEach(() => {
        cache = new ExecutionCache('test-execution-id')
    })

    describe('constructor', () => {
        it('should create an ExecutionCache instance', () => {
            expect(cache).toBeInstanceOf(ExecutionCache)
            expect(cache.executionId).toBe('test-execution-id')
            expect(cache.entries.size).toBe(0)
        })
    })

    describe('generateKey', () => {
        it('should generate a unique key for LLM cache', () => {
            const cacheKey1: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                nodeName: 'LLM Node',
                input: 'Hello, world!'
            }
            const cacheKey2: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                nodeName: 'LLM Node',
                input: 'Hello, world!'
            }
            const cacheKey3: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                nodeName: 'LLM Node',
                input: 'Different input'
            }

            const key1 = cache.generateKey(cacheKey1)
            const key2 = cache.generateKey(cacheKey2)
            const key3 = cache.generateKey(cacheKey3)

            expect(key1).toBe(key2)
            expect(key1).not.toBe(key3)
            expect(key1).toContain('LLM')
        })

        it('should handle object inputs consistently', () => {
            const cacheKey1: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                input: { prompt: 'Hello', temperature: 0.7 }
            }
            const cacheKey2: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                input: { temperature: 0.7, prompt: 'Hello' }
            }

            const key1 = cache.generateKey(cacheKey1)
            const key2 = cache.generateKey(cacheKey2)

            expect(key1).toBe(key2)
        })

        it('should include metadata in key generation', () => {
            const cacheKey1: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                input: 'Hello',
                metadata: { model: 'gpt-4' }
            }
            const cacheKey2: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                input: 'Hello',
                metadata: { model: 'gpt-3.5' }
            }

            const key1 = cache.generateKey(cacheKey1)
            const key2 = cache.generateKey(cacheKey2)

            expect(key1).not.toBe(key2)
        })
    })

    describe('set and get', () => {
        it('should store and retrieve values using string keys', () => {
            cache.set('test-key', { response: 'Hello, AI!' })
            const result = cache.get('test-key')
            expect(result).toEqual({ response: 'Hello, AI!' })
        })

        it('should store and retrieve values using ICacheKey', () => {
            const cacheKey: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                input: 'Hello'
            }
            cache.set(cacheKey, { response: 'Hi there!' })
            const result = cache.get(cacheKey)
            expect(result).toEqual({ response: 'Hi there!' })
        })

        it('should return undefined for non-existent keys', () => {
            const result = cache.get('non-existent-key')
            expect(result).toBeUndefined()
        })

        it('should track hit and miss counts', () => {
            cache.set('key-1', 'value-1')

            cache.get('key-1')
            cache.get('key-1')
            cache.get('key-2')

            const stats = cache.getStats()
            expect(stats.hitCount).toBe(2)
            expect(stats.missCount).toBe(1)
        })
    })

    describe('setError', () => {
        it('should store errors and not return them on get', () => {
            const cacheKey: ICacheKey = {
                type: CacheEntryType.TOOL,
                nodeId: 'tool-node',
                input: 'test input'
            }
            const testError = new Error('API call failed')
            cache.setError(cacheKey, testError)

            const result = cache.get(cacheKey)
            expect(result).toBeUndefined()

            const stats = cache.getStats()
            expect(stats.errorEntries).toBe(1)
            expect(stats.missCount).toBe(1)
        })

        it('should store error details', () => {
            const cacheKey: ICacheKey = {
                type: CacheEntryType.TOOL,
                nodeId: 'tool-node',
                input: 'test input'
            }
            const testError = new Error('API call failed')
            testError.stack = 'Test stack trace'
            cache.setError(cacheKey, testError)

            const key = cache.generateKey(cacheKey)
            const entry = cache.entries.get(key)
            expect(entry?.isError).toBe(true)
            expect(entry?.value.message).toBe('API call failed')
        })
    })

    describe('has', () => {
        it('should return true for existing keys', () => {
            cache.set('key-1', 'value-1')
            expect(cache.has('key-1')).toBe(true)
        })

        it('should return false for non-existent keys', () => {
            expect(cache.has('non-existent')).toBe(false)
        })

        it('should return false for error entries', () => {
            const cacheKey: ICacheKey = {
                type: CacheEntryType.LLM,
                nodeId: 'node-1',
                input: 'test'
            }
            cache.setError(cacheKey, new Error('Test error'))
            expect(cache.has(cacheKey)).toBe(false)
        })
    })

    describe('delete', () => {
        it('should delete existing entries', () => {
            cache.set('key-1', 'value-1')
            expect(cache.has('key-1')).toBe(true)

            const deleted = cache.delete('key-1')
            expect(deleted).toBe(true)
            expect(cache.has('key-1')).toBe(false)
        })

        it('should return false for non-existent keys', () => {
            const deleted = cache.delete('non-existent')
            expect(deleted).toBe(false)
        })
    })

    describe('clear', () => {
        it('should clear all entries and reset stats', () => {
            cache.set('key-1', 'value-1')
            cache.set('key-2', 'value-2')
            cache.get('key-1')

            expect(cache.entries.size).toBe(2)

            cache.clear()

            expect(cache.entries.size).toBe(0)
            const stats = cache.getStats()
            expect(stats.hitCount).toBe(0)
            expect(stats.missCount).toBe(0)
        })
    })

    describe('TTL support', () => {
        it('should respect TTL and expire entries', async () => {
            cache.set('key-1', 'value-1', undefined, 100)
            expect(cache.has('key-1')).toBe(true)

            await new Promise(resolve => setTimeout(resolve, 150))

            expect(cache.has('key-1')).toBe(false)
        })

        it('should not expire entries without TTL', async () => {
            cache.set('key-1', 'value-1')
            expect(cache.has('key-1')).toBe(true)

            await new Promise(resolve => setTimeout(resolve, 50))

            expect(cache.has('key-1')).toBe(true)
        })
    })

    describe('convenience methods', () => {
        describe('LLM cache methods', () => {
            it('should store and retrieve LLM cache', () => {
                cache.setLLMCache('llm-node-1', 'OpenAI', 'Hello', { response: 'Hi!' })
                const result = cache.getLLMCache('llm-node-1', 'OpenAI', 'Hello')
                expect(result).toEqual({ response: 'Hi!' })
            })
        })

        describe('Tool cache methods', () => {
            it('should store and retrieve Tool cache', () => {
                cache.setToolCache('tool-node-1', 'WebSearch', 'query: weather', { results: ['sunny'] })
                const result = cache.getToolCache('tool-node-1', 'WebSearch', 'query: weather')
                expect(result).toEqual({ results: ['sunny'] })
            })
        })

        describe('Retriever cache methods', () => {
            it('should store and retrieve Retriever cache', () => {
                cache.setRetrieverCache('retriever-node-1', 'Pinecone', 'What is AI?', [{ title: 'AI Guide' }])
                const result = cache.getRetrieverCache('retriever-node-1', 'Pinecone', 'What is AI?')
                expect(result).toEqual([{ title: 'AI Guide' }])
            })
        })

        describe('Embedding cache methods', () => {
            it('should store and retrieve Embedding cache', () => {
                cache.setEmbeddingCache('embedding-node-1', 'OpenAIEmbedding', ['Hello', 'World'], [[0.1, 0.2], [0.3, 0.4]])
                const result = cache.getEmbeddingCache('embedding-node-1', 'OpenAIEmbedding', ['Hello', 'World'])
                expect(result).toEqual([[0.1, 0.2], [0.3, 0.4]])
            })
        })
    })

    describe('getStats', () => {
        it('should return correct statistics', () => {
            cache.set('key-1', 'value-1')
            cache.set('key-2', 'value-2')
            cache.setError('error-key' as any, new Error('Test error'))

            cache.get('key-1')
            cache.get('key-1')
            cache.get('key-2')
            cache.get('non-existent')
            cache.get('error-key' as any)

            const stats = cache.getStats()
            expect(stats.totalEntries).toBe(3)
            expect(stats.hitCount).toBe(3)
            expect(stats.missCount).toBe(2)
            expect(stats.errorEntries).toBe(1)
        })
    })
})
