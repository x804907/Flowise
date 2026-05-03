import { randomUUID } from 'crypto'
import { ICommonObject } from 'flowise-components'
import {
    ITraceEvent,
    IExecutionTrace,
    TraceEventType
} from '../Interface.Execution'

export class ExecutionTrace implements IExecutionTrace {
    public executionId: string
    public events: ITraceEvent[]
    public parentTrace?: IExecutionTrace
    private activeEvents: Map<string, ITraceEvent>

    constructor(executionId: string, parentTrace?: IExecutionTrace) {
        this.executionId = executionId
        this.events = []
        this.parentTrace = parentTrace
        this.activeEvents = new Map()
    }

    private generateEventId(): string {
        return `evt_${randomUUID().substring(0, 12)}`
    }

    start(event: Omit<ITraceEvent, 'id' | 'executionId' | 'timestamp' | 'type'>): string {
        const eventId = this.generateEventId()
        const traceEvent: ITraceEvent = {
            id: eventId,
            executionId: this.executionId,
            type: TraceEventType.START,
            timestamp: Date.now(),
            ...event
        }
        this.activeEvents.set(eventId, traceEvent)
        this.events.push(traceEvent)
        return eventId
    }

    end(eventId: string, output?: any, metadata?: ICommonObject): void {
        const event = this.activeEvents.get(eventId)
        if (!event) {
            return
        }

        const endTime = Date.now()
        const durationMs = endTime - event.timestamp

        event.type = TraceEventType.END
        event.durationMs = durationMs
        if (output !== undefined) {
            event.output = this.sanitizeOutput(output)
        }
        if (metadata) {
            event.metadata = { ...event.metadata, ...metadata }
        }

        this.activeEvents.delete(eventId)
    }

    error(eventId: string, error: Error, metadata?: ICommonObject): void {
        const event = this.activeEvents.get(eventId)
        if (!event) {
            return
        }

        const endTime = Date.now()
        const durationMs = endTime - event.timestamp

        event.type = TraceEventType.ERROR
        event.durationMs = durationMs
        event.error = error.message
        event.errorStack = error.stack
        if (metadata) {
            event.metadata = { ...event.metadata, ...metadata }
        }

        this.activeEvents.delete(eventId)
    }

    addEvent(event: Omit<ITraceEvent, 'id' | 'executionId' | 'timestamp'>): string {
        const eventId = this.generateEventId()
        const traceEvent: ITraceEvent = {
            id: eventId,
            executionId: this.executionId,
            timestamp: Date.now(),
            ...event
        }
        this.events.push(traceEvent)
        return eventId
    }

    addLLMStart(
        nodeId: string,
        nodeName: string,
        nodeLabel: string,
        input: string | any[],
        parentEventId?: string,
        metadata?: ICommonObject
    ): string {
        return this.addEvent({
            type: TraceEventType.LLM_START,
            nodeId,
            nodeName,
            nodeLabel,
            input: this.sanitizeInput(input),
            parentEventId,
            metadata
        })
    }

    addLLMEnd(
        eventId: string,
        output: any,
        metadata?: ICommonObject
    ): void {
        const event = this.events.find(e => e.id === eventId)
        if (event) {
            const endTime = Date.now()
            event.type = TraceEventType.LLM_END
            event.durationMs = endTime - event.timestamp
            event.output = this.sanitizeOutput(output)
            if (metadata) {
                event.metadata = { ...event.metadata, ...metadata }
            }
        }
    }

    addToolStart(
        nodeId: string,
        nodeName: string,
        nodeLabel: string,
        input: string | any[],
        parentEventId?: string,
        metadata?: ICommonObject
    ): string {
        return this.addEvent({
            type: TraceEventType.TOOL_START,
            nodeId,
            nodeName,
            nodeLabel,
            input: this.sanitizeInput(input),
            parentEventId,
            metadata
        })
    }

    addToolEnd(
        eventId: string,
        output: any,
        metadata?: ICommonObject
    ): void {
        const event = this.events.find(e => e.id === eventId)
        if (event) {
            const endTime = Date.now()
            event.type = TraceEventType.TOOL_END
            event.durationMs = endTime - event.timestamp
            event.output = this.sanitizeOutput(output)
            if (metadata) {
                event.metadata = { ...event.metadata, ...metadata }
            }
        }
    }

    addRetrieverStart(
        nodeId: string,
        nodeName: string,
        nodeLabel: string,
        query: string | any,
        parentEventId?: string,
        metadata?: ICommonObject
    ): string {
        return this.addEvent({
            type: TraceEventType.RETRIEVER_START,
            nodeId,
            nodeName,
            nodeLabel,
            input: this.sanitizeInput(query),
            parentEventId,
            metadata
        })
    }

    addRetrieverEnd(
        eventId: string,
        results: any,
        metadata?: ICommonObject
    ): void {
        const event = this.events.find(e => e.id === eventId)
        if (event) {
            const endTime = Date.now()
            event.type = TraceEventType.RETRIEVER_END
            event.durationMs = endTime - event.timestamp
            event.output = this.sanitizeOutput(results)
            if (metadata) {
                event.metadata = { ...event.metadata, ...metadata }
            }
        }
    }

    addCacheHit(
        cacheKey: string,
        nodeId?: string,
        nodeName?: string,
        metadata?: ICommonObject
    ): string {
        return this.addEvent({
            type: TraceEventType.CACHE_HIT,
            nodeId,
            nodeName,
            cacheKey,
            isCacheHit: true,
            metadata
        })
    }

    addCacheMiss(
        cacheKey: string,
        nodeId?: string,
        nodeName?: string,
        metadata?: ICommonObject
    ): string {
        return this.addEvent({
            type: TraceEventType.CACHE_MISS,
            nodeId,
            nodeName,
            cacheKey,
            isCacheHit: false,
            metadata
        })
    }

    addSubflowStart(
        subflowId: string,
        parentEventId?: string,
        metadata?: ICommonObject
    ): string {
        return this.addEvent({
            type: TraceEventType.SUBFLOW_START,
            parentEventId,
            metadata: {
                ...metadata,
                subflowId
            }
        })
    }

    addSubflowEnd(
        eventId: string,
        output: any,
        metadata?: ICommonObject
    ): void {
        const event = this.events.find(e => e.id === eventId)
        if (event) {
            const endTime = Date.now()
            event.type = TraceEventType.SUBFLOW_END
            event.durationMs = endTime - event.timestamp
            event.output = this.sanitizeOutput(output)
            if (metadata) {
                event.metadata = { ...event.metadata, ...metadata }
            }
        }
    }

    getEvents(): ITraceEvent[] {
        return [...this.events]
    }

    getEvent(eventId: string): ITraceEvent | undefined {
        return this.events.find(e => e.id === eventId)
    }

    getStats(): {
        totalEvents: number
        errorEvents: number
        avgDurationMs: number
        maxDurationMs: number
    } {
        const eventsWithDuration = this.events.filter(e => e.durationMs !== undefined)
        const durations = eventsWithDuration.map(e => e.durationMs as number)

        const errorEvents = this.events.filter(e => e.type === TraceEventType.ERROR || e.error).length

        let avgDurationMs = 0
        let maxDurationMs = 0

        if (durations.length > 0) {
            avgDurationMs = durations.reduce((a, b) => a + b, 0) / durations.length
            maxDurationMs = Math.max(...durations)
        }

        return {
            totalEvents: this.events.length,
            errorEvents,
            avgDurationMs: Math.round(avgDurationMs),
            maxDurationMs
        }
    }

    private sanitizeInput(input: any): any {
        if (input === undefined || input === null) {
            return input
        }

        if (typeof input === 'string') {
            return input.length > 1000 ? input.substring(0, 1000) + '...(truncated)' : input
        }

        if (Array.isArray(input)) {
            return input.slice(0, 10).map((item: any, index: number) => {
                const sanitized = this.sanitizeInput(item)
                return sanitized
            })
        }

        if (typeof input === 'object') {
            const sanitized: ICommonObject = {}
            const keys = Object.keys(input).slice(0, 20)
            for (const key of keys) {
                if (key.toLowerCase().includes('key') || key.toLowerCase().includes('secret') || key.toLowerCase().includes('token') || key.toLowerCase().includes('password')) {
                    sanitized[key] = '[REDACTED]'
                } else {
                    sanitized[key] = this.sanitizeInput(input[key])
                }
            }
            return sanitized
        }

        return input
    }

    private sanitizeOutput(output: any): any {
        if (output === undefined || output === null) {
            return output
        }

        if (typeof output === 'string') {
            return output.length > 2000 ? output.substring(0, 2000) + '...(truncated)' : output
        }

        if (Array.isArray(output)) {
            return output.slice(0, 50).map((item: any) => this.sanitizeOutput(item))
        }

        if (typeof output === 'object') {
            const sanitized: ICommonObject = {}
            const keys = Object.keys(output).slice(0, 30)
            for (const key of keys) {
                sanitized[key] = this.sanitizeOutput(output[key])
            }
            return sanitized
        }

        return output
    }

    toJSON(): ICommonObject {
        return {
            executionId: this.executionId,
            eventCount: this.events.length,
            events: this.events,
            stats: this.getStats()
        }
    }
}
