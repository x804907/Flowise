import { ICommonObject } from 'flowise-components'

export enum ExecutionType {
    CHATFLOW = 'CHATFLOW',
    AGENTFLOW = 'AGENTFLOW',
    TOOL = 'TOOL',
    SUBFLOW = 'SUBFLOW',
    ITERATION = 'ITERATION',
    LOOP = 'LOOP'
}

export enum CacheEntryType {
    LLM = 'LLM',
    TOOL = 'TOOL',
    RETRIEVER = 'RETRIEVER',
    EMBEDDING = 'EMBEDDING',
    CUSTOM = 'CUSTOM'
}

export enum TraceEventType {
    START = 'START',
    END = 'END',
    ERROR = 'ERROR',
    LLM_START = 'LLM_START',
    LLM_END = 'LLM_END',
    TOOL_START = 'TOOL_START',
    TOOL_END = 'TOOL_END',
    RETRIEVER_START = 'RETRIEVER_START',
    RETRIEVER_END = 'RETRIEVER_END',
    CACHE_HIT = 'CACHE_HIT',
    CACHE_MISS = 'CACHE_MISS',
    SUBFLOW_START = 'SUBFLOW_START',
    SUBFLOW_END = 'SUBFLOW_END'
}

export interface ICacheKey {
    type: CacheEntryType
    nodeId?: string
    nodeName?: string
    input: string | ICommonObject
    metadata?: ICommonObject
}

export interface ICacheEntry<T = any> {
    key: string
    type: CacheEntryType
    value: T
    createdAt: number
    ttl?: number
    metadata?: ICommonObject
    isError?: boolean
}

export interface ITraceEvent {
    id: string
    executionId: string
    parentEventId?: string
    type: TraceEventType
    timestamp: number
    durationMs?: number
    nodeId?: string
    nodeName?: string
    nodeLabel?: string
    input?: any
    output?: any
    error?: string
    errorStack?: string
    metadata?: ICommonObject
    cacheKey?: string
    isCacheHit?: boolean
}

export interface IExecutionStats {
    totalDurationMs: number
    nodeCount: number
    llmCallCount: number
    toolCallCount: number
    retrieverCallCount: number
    cacheHitCount: number
    cacheMissCount: number
    errorCount: number
}

export interface IExecutionContext {
    executionId: string
    parentExecutionId?: string
    chatflowId: string
    chatId: string
    sessionId: string
    type: ExecutionType
    createdAt: number
    state: ICommonObject
    cache: IExecutionCache
    trace: IExecutionTrace
    stats: IExecutionStats
    abortController?: AbortController
    isRecursive?: boolean
    iterationContext?: ICommonObject
}

export interface IExecutionCache {
    executionId: string
    entries: Map<string, ICacheEntry>
    get<T = any>(key: string | ICacheKey): T | undefined
    set<T = any>(key: string | ICacheKey, value: T, metadata?: ICommonObject, ttl?: number): void
    setError(key: string | ICacheKey, error: Error, metadata?: ICommonObject): void
    has(key: string | ICacheKey): boolean
    delete(key: string | ICacheKey): boolean
    clear(): void
    generateKey(cacheKey: ICacheKey): string
    getStats(): {
        totalEntries: number
        hitCount: number
        missCount: number
        errorEntries: number
    }
}

export interface IExecutionTrace {
    executionId: string
    events: ITraceEvent[]
    parentTrace?: IExecutionTrace
    start(event: Omit<ITraceEvent, 'id' | 'executionId' | 'timestamp' | 'type'>): string
    end(eventId: string, output?: any, metadata?: ICommonObject): void
    error(eventId: string, error: Error, metadata?: ICommonObject): void
    addEvent(event: Omit<ITraceEvent, 'id' | 'executionId' | 'timestamp'>): string
    getEvents(): ITraceEvent[]
    getEvent(eventId: string): ITraceEvent | undefined
    getStats(): {
        totalEvents: number
        errorEvents: number
        avgDurationMs: number
        maxDurationMs: number
    }
    toJSON(): ICommonObject
}

export interface IExecuteFlowExtendedParams {
    executionContext?: IExecutionContext
    parentExecutionId?: string
}
