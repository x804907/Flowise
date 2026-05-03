import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals'
import {
    NodeExecutionCache,
    NodeExecutionCacheStatus,
    INodeExecutionCacheEntry,
    INodeExecutionCacheConfig,
    createNodeExecutionCache
} from './NodeExecutionCache'

jest.mock('./logger', () => ({
    default: {
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
    }
}))

const ORIGINAL_ENV = process.env

describe('NodeExecutionCache', () => {
    beforeAll(() => {
        jest.resetModules()
    })

    beforeEach(() => {
        process.env = { ...ORIGINAL_ENV }
        jest.clearAllMocks()
    })

    afterEach(() => {
        process.env = ORIGINAL_ENV
    })

    describe('constructor and initialization', () => {
        it('creates cache with default config', () => {
            const cache = new NodeExecutionCache()
            expect(cache).toBeDefined()
            expect(cache.getRunId()).toBeDefined()
        })

        it('creates cache with custom config', () => {
            const customConfig: Partial<INodeExecutionCacheConfig> = {
                enabled: true,
                maxEntriesPerRun: 500
            }
            const cache = new NodeExecutionCache(customConfig)
            expect(cache.isEnabled()).toBe(true)
        })

        it('respects NODE_EXECUTION_CACHE_ENABLED env var when not explicitly disabled', () => {
            process.env.NODE_EXECUTION_CACHE_ENABLED = 'true'
            const cache = new NodeExecutionCache()
            expect(cache.isEnabled()).toBe(true)
        })

        it('createNodeExecutionCache factory function works correctly', () => {
            const cache = createNodeExecutionCache('test-run-id', 'chat-123', 'session-456', {
                enabled: true
            })
            expect(cache).toBeInstanceOf(NodeExecutionCache)
        })
    })

    describe('isEnabled and setEnabled', () => {
        it('reports disabled when config.enabled is false', () => {
            const cache = new NodeExecutionCache({ enabled: false })
            expect(cache.isEnabled()).toBe(false)
        })

        it('reports enabled when config.enabled is true', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            expect(cache.isEnabled()).toBe(true)
        })

        it('can toggle enabled state via setEnabled', () => {
            const cache = new NodeExecutionCache({ enabled: false })
            expect(cache.isEnabled()).toBe(false)
            cache.setEnabled(true)
            expect(cache.isEnabled()).toBe(true)
        })
    })

    describe('generateCacheKey', () => {
        it('generates a consistent key for identical inputs', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const inputs = { prompt: 'Hello', temperature: 0.7 }

            const key1 = cache.generateCacheKey('ChatOpenAI', 'LLMs', inputs)
            const key2 = cache.generateCacheKey('ChatOpenAI', 'LLMs', inputs)

            expect(key1).toBe(key2)
            expect(key1).not.toBeNull()
        })

        it('generates different keys for different node names', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const inputs = { prompt: 'Hello' }

            const key1 = cache.generateCacheKey('ChatOpenAI', 'LLMs', inputs)
            const key2 = cache.generateCacheKey('ChatAnthropic', 'LLMs', inputs)

            expect(key1).not.toBe(key2)
        })

        it('generates different keys for different inputs', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            const key1 = cache.generateCacheKey('ChatOpenAI', 'LLMs', { prompt: 'Hello' })
            const key2 = cache.generateCacheKey('ChatOpenAI', 'LLMs', { prompt: 'Goodbye' })

            expect(key1).not.toBe(key2)
        })

        it('returns null for excluded node names', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            const key = cache.generateCacheKey('setVariable', 'Misc', { varName: 'test' })
            expect(key).toBeNull()
        })

        it('returns null for excluded categories', () => {
            const cache = new NodeExecutionCache({ enabled: true, excludeCategories: ['Memory'] })

            const key = cache.generateCacheKey('BufferMemory', 'Memory', { memoryKey: 'chat_history' })
            expect(key).toBeNull()
        })

        it('includes additionalContext in key generation', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const inputs = { prompt: 'Hello' }

            const key1 = cache.generateCacheKey('ChatOpenAI', 'LLMs', inputs, { question: 'Hello world' })
            const key2 = cache.generateCacheKey('ChatOpenAI', 'LLMs', inputs, { question: 'Goodbye world' })

            expect(key1).not.toBe(key2)
        })
    })

    describe('isNodeExcluded', () => {
        it('excludes control flow nodes', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            expect(cache.isNodeExcluded('ifElseFunction', 'Logic')).toBe(true)
            expect(cache.isNodeExcluded('conditionAgentflow', 'Logic')).toBe(true)
            expect(cache.isNodeExcluded('setVariable', 'Misc')).toBe(true)
        })

        it('does not exclude regular LLM nodes', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            expect(cache.isNodeExcluded('ChatOpenAI', 'LLMs')).toBe(false)
            expect(cache.isNodeExcluded('GoogleSearch', 'Tools')).toBe(false)
        })
    })

    describe('get and set operations', () => {
        it('stores and retrieves cache entries correctly', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const key = 'test-key-123'
            const output = { content: 'Test response' }

            cache.set(
                key,
                'node-1',
                'ChatOpenAI',
                'OpenAI Chat',
                'LLMs',
                { prompt: 'Hello' },
                output,
                100
            )

            const result = cache.get(key)
            expect(result).toBeDefined()
            expect(result?.output).toEqual(output)
            expect(result?.status).toBe(NodeExecutionCacheStatus.MISS)
        })

        it('returns undefined when cache is disabled', () => {
            const cache = new NodeExecutionCache({ enabled: false })
            const key = 'test-key-123'

            cache.set(
                key,
                'node-1',
                'ChatOpenAI',
                'OpenAI Chat',
                'LLMs',
                { prompt: 'Hello' },
                { content: 'Test response' }
            )

            const result = cache.get(key)
            expect(result).toBeUndefined()
        })

        it('has() returns correct value', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const key = 'test-key'

            expect(cache.has(key)).toBe(false)
            cache.set(
                key,
                'node-1',
                'ChatOpenAI',
                'OpenAI Chat',
                'LLMs',
                { prompt: 'Hello' },
                { content: 'Test' }
            )
            expect(cache.has(key)).toBe(true)
        })

        it('returns cloned objects to prevent mutation', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const key = 'test-key'
            const originalOutput = { content: 'Original' }

            cache.set(
                key,
                'node-1',
                'ChatOpenAI',
                'OpenAI Chat',
                'LLMs',
                { prompt: 'Hello' },
                originalOutput
            )

            const result = cache.get(key)
            if (result) {
                result.output.content = 'Modified'
            }

            const result2 = cache.get(key)
            expect(result2?.output.content).toBe('Original')
        })
    })

    describe('markAsHit', () => {
        it('marks entry as hit and updates status', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const key = 'test-key'

            cache.set(
                key,
                'node-1',
                'ChatOpenAI',
                'OpenAI Chat',
                'LLMs',
                { prompt: 'Hello' },
                { content: 'Test' }
            )

            const entry = cache.get(key)!
            const hitEntry = cache.markAsHit(entry)

            expect(hitEntry.status).toBe(NodeExecutionCacheStatus.HIT)
        })
    })

    describe('markAsFailed', () => {
        it('creates failed entry with error info', () => {
            const cache = new NodeExecutionCache({ enabled: true })
            const error = new Error('Test error message')

            const failedEntry = cache.markAsFailed(
                'test-key',
                'node-1',
                'ChatOpenAI',
                'OpenAI Chat',
                'LLMs',
                { prompt: 'Hello' },
                error
            )

            expect(failedEntry.status).toBe(NodeExecutionCacheStatus.FAILED)
            expect(failedEntry.output.error).toBe('Test error message')
        })
    })

    describe('getStats', () => {
        it('returns correct statistics', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            cache.set('key1', 'n1', 'LLM', 'Node 1', 'LLMs', {}, { content: 'A' })
            cache.set('key2', 'n2', 'LLM', 'Node 2', 'LLMs', {}, { content: 'B' })

            const entry1 = cache.get('key1')!
            cache.markAsHit(entry1)

            const stats = cache.getStats()

            expect(stats.totalEntries).toBe(2)
            expect(stats.hitCount).toBe(1)
            expect(stats.missCount).toBe(1)
            expect(stats.failedCount).toBe(0)
        })
    })

    describe('getAllEntries', () => {
        it('returns all stored entries', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            cache.set('key1', 'n1', 'LLM', 'Node 1', 'LLMs', {}, { content: 'A' })
            cache.set('key2', 'n2', 'Tool', 'Node 2', 'Tools', {}, { content: 'B' })

            const entries = cache.getAllEntries()
            expect(entries.length).toBe(2)
        })
    })

    describe('clear', () => {
        it('removes all entries from cache', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            cache.set('key1', 'n1', 'LLM', 'Node 1', 'LLMs', {}, { content: 'A' })
            cache.set('key2', 'n2', 'Tool', 'Node 2', 'Tools', {}, { content: 'B' })

            expect(cache.getAllEntries().length).toBe(2)

            cache.clear()

            expect(cache.getAllEntries().length).toBe(0)
        })
    })

    describe('maxEntriesPerRun limit', () => {
        it('evicts oldest entries when max limit reached', () => {
            const cache = new NodeExecutionCache({ enabled: true, maxEntriesPerRun: 2 })

            cache.set('key1', 'n1', 'LLM', 'Node 1', 'LLMs', {}, { content: 'A' })
            cache.set('key2', 'n2', 'LLM', 'Node 2', 'LLMs', {}, { content: 'B' })
            cache.set('key3', 'n3', 'LLM', 'Node 3', 'LLMs', {}, { content: 'C' })

            const entries = cache.getAllEntries()
            expect(entries.length).toBe(2)
            expect(cache.has('key1')).toBe(false)
        })
    })

    describe('sanitizeForCache behavior', () => {
        it('excludes sessionId and chatId from cache key', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            const key1 = cache.generateCacheKey('ChatOpenAI', 'LLMs', {
                prompt: 'Hello',
                sessionId: 'session-1',
                chatId: 'chat-1'
            })

            const key2 = cache.generateCacheKey('ChatOpenAI', 'LLMs', {
                prompt: 'Hello',
                sessionId: 'session-2',
                chatId: 'chat-2'
            })

            expect(key1).toBe(key2)
        })

        it('excludes functions from cache key', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            const key1 = cache.generateCacheKey('ChatOpenAI', 'LLMs', {
                prompt: 'Hello',
                callback: () => {}
            })

            const key2 = cache.generateCacheKey('ChatOpenAI', 'LLMs', {
                prompt: 'Hello',
                callback: () => console.log('different')
            })

            expect(key1).toBe(key2)
        })

        it('handles nested objects correctly', () => {
            const cache = new NodeExecutionCache({ enabled: true })

            const key1 = cache.generateCacheKey('ChatOpenAI', 'LLMs', {
                prompt: 'Hello',
                options: { temperature: 0.7, maxTokens: 100 }
            })

            const key2 = cache.generateCacheKey('ChatOpenAI', 'LLMs', {
                prompt: 'Hello',
                options: { maxTokens: 100, temperature: 0.7 }
            })

            expect(key1).toBe(key2)
        })
    })
})
