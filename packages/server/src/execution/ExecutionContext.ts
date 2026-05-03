import { randomUUID } from 'crypto'
import { ICommonObject } from 'flowise-components'
import {
    IExecutionContext,
    IExecutionStats,
    ExecutionType,
    IExecuteFlowExtendedParams
} from '../Interface.Execution'
import { ExecutionCache } from './ExecutionCache'
import { ExecutionTrace } from './ExecutionTrace'

export class ExecutionContext implements IExecutionContext {
    public executionId: string
    public parentExecutionId?: string
    public chatflowId: string
    public chatId: string
    public sessionId: string
    public type: ExecutionType
    public createdAt: number
    public state: ICommonObject
    public cache: ExecutionCache
    public trace: ExecutionTrace
    public stats: IExecutionStats
    public abortController?: AbortController
    public isRecursive?: boolean
    public iterationContext?: ICommonObject

    constructor(options: {
        chatflowId: string
        chatId: string
        sessionId: string
        type?: ExecutionType
        parentExecutionId?: string
        parentTrace?: ExecutionTrace
        abortController?: AbortController
        isRecursive?: boolean
        iterationContext?: ICommonObject
    }) {
        this.executionId = this.generateExecutionId()
        this.parentExecutionId = options.parentExecutionId
        this.chatflowId = options.chatflowId
        this.chatId = options.chatId
        this.sessionId = options.sessionId
        this.type = options.type || ExecutionType.CHATFLOW
        this.createdAt = Date.now()
        this.state = {}
        this.cache = new ExecutionCache(this.executionId)
        this.trace = new ExecutionTrace(this.executionId, options.parentTrace)
        this.abortController = options.abortController
        this.isRecursive = options.isRecursive
        this.iterationContext = options.iterationContext
        this.stats = {
            totalDurationMs: 0,
            nodeCount: 0,
            llmCallCount: 0,
            toolCallCount: 0,
            retrieverCallCount: 0,
            cacheHitCount: 0,
            cacheMissCount: 0,
            errorCount: 0
        }
    }

    private generateExecutionId(): string {
        return `exec_${randomUUID().substring(0, 16)}`
    }

    static fromExisting(existingContext: IExecutionContext, options?: {
        chatflowId?: string
        type?: ExecutionType
        isRecursive?: boolean
        iterationContext?: ICommonObject
    }): ExecutionContext {
        return new ExecutionContext({
            chatflowId: options?.chatflowId || existingContext.chatflowId,
            chatId: existingContext.chatId,
            sessionId: existingContext.sessionId,
            type: options?.type || existingContext.type,
            parentExecutionId: existingContext.executionId,
            parentTrace: existingContext.trace as ExecutionTrace,
            abortController: existingContext.abortController,
            isRecursive: options?.isRecursive,
            iterationContext: options?.iterationContext
        })
    }

    static fromExtendedParams(
        chatflowId: string,
        chatId: string,
        sessionId: string,
        extendedParams?: IExecuteFlowExtendedParams
    ): ExecutionContext {
        if (extendedParams?.executionContext) {
            return ExecutionContext.fromExisting(extendedParams.executionContext, {
                chatflowId
            })
        }

        return new ExecutionContext({
            chatflowId,
            chatId,
            sessionId,
            parentExecutionId: extendedParams?.parentExecutionId
        })
    }

    startNode(nodeId: string, nodeName: string, nodeLabel: string): string {
        this.stats.nodeCount++
        return this.trace.start({
            nodeId,
            nodeName,
            nodeLabel
        })
    }

    endNode(eventId: string, output?: any): void {
        this.trace.end(eventId, output)
    }

    errorNode(eventId: string, error: Error): void {
        this.stats.errorCount++
        this.trace.error(eventId, error)
    }

    incrementLLMCall(): void {
        this.stats.llmCallCount++
    }

    incrementToolCall(): void {
        this.stats.toolCallCount++
    }

    incrementRetrieverCall(): void {
        this.stats.retrieverCallCount++
    }

    incrementCacheHit(): void {
        this.stats.cacheHitCount++
    }

    incrementCacheMiss(): void {
        this.stats.cacheMissCount++
    }

    getFinalStats(): IExecutionStats {
        const traceStats = this.trace.getStats()
        const cacheStats = this.cache.getStats()

        return {
            ...this.stats,
            totalDurationMs: Date.now() - this.createdAt,
            cacheHitCount: cacheStats.hitCount,
            cacheMissCount: cacheStats.missCount,
            errorCount: traceStats.errorEvents
        }
    }

    setState(key: string, value: any): void {
        this.state[key] = value
    }

    getState<T = any>(key: string): T | undefined {
        return this.state[key] as T
    }

    hasState(key: string): boolean {
        return key in this.state
    }

    toJSON(): ICommonObject {
        return {
            executionId: this.executionId,
            parentExecutionId: this.parentExecutionId,
            chatflowId: this.chatflowId,
            chatId: this.chatId,
            sessionId: this.sessionId,
            type: this.type,
            createdAt: this.createdAt,
            stats: this.getFinalStats(),
            isRecursive: this.isRecursive,
            iterationContext: this.iterationContext ? Object.keys(this.iterationContext) : undefined
        }
    }
}
