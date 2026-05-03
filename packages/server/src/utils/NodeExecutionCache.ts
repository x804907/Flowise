import { createHash } from 'crypto'
import { cloneDeep, isEqual } from 'lodash'
import { ICommonObject } from 'flowise-components'
import logger from './logger'

export enum NodeExecutionCacheStatus {
    HIT = 'CACHE_HIT',
    MISS = 'CACHE_MISS',
    SKIPPED = 'CACHE_SKIPPED',
    FAILED = 'EXECUTION_FAILED'
}

export interface INodeExecutionCacheEntry {
    key: string
    nodeId: string
    nodeName: string
    nodeLabel: string
    nodeCategory: string
    inputs: ICommonObject
    output: any
    status: NodeExecutionCacheStatus
    timestamp: number
    executionTimeMs?: number
}

export interface INodeExecutionCacheConfig {
    enabled: boolean
    excludeCategories: string[]
    excludeNodeNames: string[]
    maxEntriesPerRun: number
}

const DEFAULT_CONFIG: INodeExecutionCacheConfig = {
    enabled: process.env.NODE_EXECUTION_CACHE_ENABLED === 'true',
    excludeCategories: ['Memory', 'Cache'],
    excludeNodeNames: ['setVariable', 'ifElseFunction', 'conditionAgentflow', 'conditionAgentAgentflow', 'humanInputAgentflow', 'loopAgentflow', 'iterationAgentflow'],
    maxEntriesPerRun: 1000
}

export class NodeExecutionCache {
    private cache: Map<string, INodeExecutionCacheEntry> = new Map()
    private config: INodeExecutionCacheConfig
    private runId: string
    private chatId?: string
    private sessionId?: string

    constructor(config: Partial<INodeExecutionCacheConfig> = {}, runId?: string, chatId?: string, sessionId?: string) {
        this.config = { ...DEFAULT_CONFIG, ...config }
        this.runId = runId || this.generateRunId()
        this.chatId = chatId
        this.sessionId = sessionId
    }

    private generateRunId(): string {
        return `run_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`
    }

    isEnabled(): boolean {
        return this.config.enabled
    }

    setEnabled(enabled: boolean): void {
        this.config.enabled = enabled
    }

    getRunId(): string {
        return this.runId
    }

    generateCacheKey(
        nodeName: string,
        nodeCategory: string,
        inputs: ICommonObject,
        additionalContext?: ICommonObject
    ): string | null {
        if (this.isNodeExcluded(nodeName, nodeCategory)) {
            return null
        }

        const cacheData = {
            nodeName,
            nodeCategory,
            inputs: this.sanitizeForCache(inputs),
            context: additionalContext ? this.sanitizeForCache(additionalContext) : undefined
        }

        const jsonString = JSON.stringify(cacheData)
        return this.hashString(jsonString)
    }

    private sanitizeForCache(obj: any): any {
        if (obj === null || obj === undefined) {
            return obj
        }

        if (typeof obj === 'string' || typeof obj === 'number' || typeof obj === 'boolean') {
            return obj
        }

        if (Array.isArray(obj)) {
            return obj.map((item) => this.sanitizeForCache(item))
        }

        if (typeof obj === 'object') {
            const sanitized: ICommonObject = {}
            const keys = Object.keys(obj).sort()

            for (const key of keys) {
                if (key === 'sessionId' || key === 'chatId' || key === 'runId' || key === 'timestamp' || key === 'abortController') {
                    continue
                }

                if (typeof obj[key] === 'function') {
                    continue
                }

                sanitized[key] = this.sanitizeForCache(obj[key])
            }

            return sanitized
        }

        return String(obj)
    }

    private hashString(str: string): string {
        return createHash('sha256').update(str, 'utf8').digest('hex')
    }

    isNodeExcluded(nodeName: string, nodeCategory: string): boolean {
        if (this.config.excludeNodeNames.includes(nodeName)) {
            return true
        }
        if (this.config.excludeCategories.includes(nodeCategory)) {
            return true
        }
        return false
    }

    get(key: string): INodeExecutionCacheEntry | undefined {
        if (!this.config.enabled) {
            return undefined
        }

        const entry = this.cache.get(key)
        if (entry) {
            logger.debug(
                `[NodeExecutionCache] Cache HIT for key ${key.substring(0, 16)}... (node: ${entry.nodeLabel})`
            )
            return cloneDeep(entry)
        }
        return undefined
    }

    set(
        key: string,
        nodeId: string,
        nodeName: string,
        nodeLabel: string,
        nodeCategory: string,
        inputs: ICommonObject,
        output: any,
        executionTimeMs?: number
    ): INodeExecutionCacheEntry {
        if (!this.config.enabled) {
            const entry: INodeExecutionCacheEntry = {
                key,
                nodeId,
                nodeName,
                nodeLabel,
                nodeCategory,
                inputs: cloneDeep(inputs),
                output: cloneDeep(output),
                status: NodeExecutionCacheStatus.SKIPPED,
                timestamp: Date.now(),
                executionTimeMs
            }
            return entry
        }

        if (this.cache.size >= this.config.maxEntriesPerRun) {
            const firstKey = this.cache.keys().next().value
            if (firstKey) {
                this.cache.delete(firstKey)
            }
        }

        const entry: INodeExecutionCacheEntry = {
            key,
            nodeId,
            nodeName,
            nodeLabel,
            nodeCategory,
            inputs: cloneDeep(inputs),
            output: cloneDeep(output),
            status: NodeExecutionCacheStatus.MISS,
            timestamp: Date.now(),
            executionTimeMs
        }

        this.cache.set(key, entry)

        logger.debug(
            `[NodeExecutionCache] Cache STORE for key ${key.substring(0, 16)}... (node: ${nodeLabel}, category: ${nodeCategory})`
        )

        return entry
    }

    markAsHit(entry: INodeExecutionCacheEntry): INodeExecutionCacheEntry {
        const updatedEntry = { ...entry, status: NodeExecutionCacheStatus.HIT }
        logger.debug(
            `[NodeExecutionCache] Using cached result for node: ${entry.nodeLabel} (key: ${entry.key.substring(0, 16)}...)`
        )
        return updatedEntry
    }

    markAsFailed(
        key: string,
        nodeId: string,
        nodeName: string,
        nodeLabel: string,
        nodeCategory: string,
        inputs: ICommonObject,
        error: Error
    ): INodeExecutionCacheEntry {
        const entry: INodeExecutionCacheEntry = {
            key,
            nodeId,
            nodeName,
            nodeLabel,
            nodeCategory,
            inputs: cloneDeep(inputs),
            output: { error: error.message },
            status: NodeExecutionCacheStatus.FAILED,
            timestamp: Date.now()
        }

        logger.warn(
            `[NodeExecutionCache] Execution FAILED for node: ${nodeLabel}, not caching result`
        )

        return entry
    }

    has(key: string): boolean {
        if (!this.config.enabled) {
            return false
        }
        return this.cache.has(key)
    }

    getAllEntries(): INodeExecutionCacheEntry[] {
        return Array.from(this.cache.values())
    }

    getStats(): {
        totalEntries: number
        hitCount: number
        missCount: number
        failedCount: number
        skippedCount: number
    } {
        const entries = this.getAllEntries()
        return {
            totalEntries: entries.length,
            hitCount: entries.filter((e) => e.status === NodeExecutionCacheStatus.HIT).length,
            missCount: entries.filter((e) => e.status === NodeExecutionCacheStatus.MISS).length,
            failedCount: entries.filter((e) => e.status === NodeExecutionCacheStatus.FAILED).length,
            skippedCount: entries.filter((e) => e.status === NodeExecutionCacheStatus.SKIPPED).length
        }
    }

    clear(): void {
        this.cache.clear()
        logger.debug(`[NodeExecutionCache] Cache cleared for run: ${this.runId}`)
    }
}

export function createNodeExecutionCache(
    runId?: string,
    chatId?: string,
    sessionId?: string,
    config?: Partial<INodeExecutionCacheConfig>
): NodeExecutionCache {
    return new NodeExecutionCache(config, runId, chatId, sessionId)
}
