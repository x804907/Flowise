import { createHash } from 'crypto'
import { ICommonObject } from 'flowise-components'
import {
    ICacheKey,
    ICacheEntry,
    IExecutionCache,
    CacheEntryType
} from '../Interface.Execution'

export class ExecutionCache implements IExecutionCache {
    public executionId: string
    public entries: Map<string, ICacheEntry>
    private hitCount: number = 0
    private missCount: number = 0

    constructor(executionId: string) {
        this.executionId = executionId
        this.entries = new Map()
    }

    generateKey(cacheKey: ICacheKey): string {
        const keyParts: string[] = [
            cacheKey.type,
            cacheKey.nodeId || '',
            cacheKey.nodeName || ''
        ]

        let inputStr: string
        if (typeof cacheKey.input === 'string') {
            inputStr = cacheKey.input
        } else {
            try {
                inputStr = JSON.stringify(cacheKey.input, Object.keys(cacheKey.input).sort())
            } catch {
                inputStr = String(cacheKey.input)
            }
        }

        const inputHash = createHash('sha256').update(inputStr).digest('hex').substring(0, 16)
        keyParts.push(inputHash)

        if (cacheKey.metadata && Object.keys(cacheKey.metadata).length > 0) {
            try {
                const metadataStr = JSON.stringify(cacheKey.metadata, Object.keys(cacheKey.metadata).sort())
                const metadataHash = createHash('sha256').update(metadataStr).digest('hex').substring(0, 8)
                keyParts.push(metadataHash)
            } catch {
                // Ignore metadata if it can't be stringified
            }
        }

        return keyParts.filter(Boolean).join(':')
    }

    private normalizeKey(key: string | ICacheKey): string {
        if (typeof key === 'string') {
            return key
        }
        return this.generateKey(key)
    }

    get<T = any>(key: string | ICacheKey): T | undefined {
        const normalizedKey = this.normalizeKey(key)
        const entry = this.entries.get(normalizedKey)

        if (!entry) {
            this.missCount++
            return undefined
        }

        if (entry.ttl && Date.now() - entry.createdAt > entry.ttl) {
            this.entries.delete(normalizedKey)
            this.missCount++
            return undefined
        }

        if (entry.isError) {
            this.missCount++
            return undefined
        }

        this.hitCount++
        return entry.value as T
    }

    set<T = any>(key: string | ICacheKey, value: T, metadata?: ICommonObject, ttl?: number): void {
        const normalizedKey = this.normalizeKey(key)
        const entry: ICacheEntry<T> = {
            key: normalizedKey,
            type: typeof key === 'string' ? CacheEntryType.CUSTOM : key.type,
            value,
            createdAt: Date.now(),
            ttl,
            metadata,
            isError: false
        }
        this.entries.set(normalizedKey, entry)
    }

    setError(key: string | ICacheKey, error: Error, metadata?: ICommonObject): void {
        const normalizedKey = this.normalizeKey(key)
        const entry: ICacheEntry = {
            key: normalizedKey,
            type: typeof key === 'string' ? CacheEntryType.CUSTOM : key.type,
            value: {
                message: error.message,
                name: error.name,
                stack: error.stack
            },
            createdAt: Date.now(),
            metadata,
            isError: true
        }
        this.entries.set(normalizedKey, entry)
    }

    has(key: string | ICacheKey): boolean {
        const normalizedKey = this.normalizeKey(key)
        const entry = this.entries.get(normalizedKey)

        if (!entry) {
            return false
        }

        if (entry.ttl && Date.now() - entry.createdAt > entry.ttl) {
            this.entries.delete(normalizedKey)
            return false
        }

        return !entry.isError
    }

    delete(key: string | ICacheKey): boolean {
        const normalizedKey = this.normalizeKey(key)
        return this.entries.delete(normalizedKey)
    }

    clear(): void {
        this.entries.clear()
        this.hitCount = 0
        this.missCount = 0
    }

    getStats(): {
        totalEntries: number
        hitCount: number
        missCount: number
        errorEntries: number
    } {
        let errorEntries = 0
        for (const entry of this.entries.values()) {
            if (entry.isError) {
                errorEntries++
            }
        }

        return {
            totalEntries: this.entries.size,
            hitCount: this.hitCount,
            missCount: this.missCount,
            errorEntries
        }
    }

    getLLMCache(nodeId: string, nodeName: string, prompt: string | ICommonObject, metadata?: ICommonObject): any | undefined {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.LLM,
            nodeId,
            nodeName,
            input: prompt,
            metadata
        }
        return this.get(cacheKey)
    }

    setLLMCache(
        nodeId: string,
        nodeName: string,
        prompt: string | ICommonObject,
        response: any,
        metadata?: ICommonObject,
        ttl?: number
    ): void {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.LLM,
            nodeId,
            nodeName,
            input: prompt,
            metadata
        }
        this.set(cacheKey, response, metadata, ttl)
    }

    getToolCache(nodeId: string, nodeName: string, toolInput: string | ICommonObject, metadata?: ICommonObject): any | undefined {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.TOOL,
            nodeId,
            nodeName,
            input: toolInput,
            metadata
        }
        return this.get(cacheKey)
    }

    setToolCache(
        nodeId: string,
        nodeName: string,
        toolInput: string | ICommonObject,
        result: any,
        metadata?: ICommonObject,
        ttl?: number
    ): void {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.TOOL,
            nodeId,
            nodeName,
            input: toolInput,
            metadata
        }
        this.set(cacheKey, result, metadata, ttl)
    }

    getRetrieverCache(
        nodeId: string,
        nodeName: string,
        query: string | ICommonObject,
        metadata?: ICommonObject
    ): any | undefined {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.RETRIEVER,
            nodeId,
            nodeName,
            input: query,
            metadata
        }
        return this.get(cacheKey)
    }

    setRetrieverCache(
        nodeId: string,
        nodeName: string,
        query: string | ICommonObject,
        results: any,
        metadata?: ICommonObject,
        ttl?: number
    ): void {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.RETRIEVER,
            nodeId,
            nodeName,
            input: query,
            metadata
        }
        this.set(cacheKey, results, metadata, ttl)
    }

    getEmbeddingCache(
        nodeId: string,
        nodeName: string,
        texts: string | string[] | ICommonObject,
        metadata?: ICommonObject
    ): any | undefined {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.EMBEDDING,
            nodeId,
            nodeName,
            input: texts,
            metadata
        }
        return this.get(cacheKey)
    }

    setEmbeddingCache(
        nodeId: string,
        nodeName: string,
        texts: string | string[] | ICommonObject,
        embeddings: any,
        metadata?: ICommonObject,
        ttl?: number
    ): void {
        const cacheKey: ICacheKey = {
            type: CacheEntryType.EMBEDDING,
            nodeId,
            nodeName,
            input: texts,
            metadata
        }
        this.set(cacheKey, embeddings, metadata, ttl)
    }
}
