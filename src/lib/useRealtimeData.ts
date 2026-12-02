import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

const FALLBACK_REFRESH_MS = 30000
let channelCounter = 0

/**
 * Loads data and reloads it whenever any of `tables` changes in Supabase (realtime),
 * when the tab becomes visible again, and every 30s as a fallback.
 */
export function useRealtimeData<T>(load: () => Promise<T>, tables: string[], initial: T, enabled = true) {
    const [data, setData] = useState<T>(initial)
    const [isLoading, setIsLoading] = useState(true)
    const [isLive, setIsLive] = useState(false)
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
    const loadRef = useRef(load)
    loadRef.current = load
    const timer = useRef<ReturnType<typeof setTimeout>>()
    const tablesKey = tables.join(',')

    const reload = useCallback(async () => {
        try {
            setData(await loadRef.current())
            setLastUpdated(new Date())
        } catch (error) {
            console.error(`Error loading ${tablesKey}:`, error)
        } finally {
            setIsLoading(false)
        }
    }, [tablesKey])

    useEffect(() => {
        if (!enabled) return
        reload()

        // Several changes can land at once; batch them into a single reload
        const scheduleReload = () => {
            clearTimeout(timer.current)
            timer.current = setTimeout(reload, 250)
        }

        let channel = supabase.channel(`realtime-${tablesKey}-${++channelCounter}`)
        tablesKey.split(',').forEach(table => {
            channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, scheduleReload)
        })
        channel.subscribe(status => setIsLive(status === 'SUBSCRIBED'))

        const onVisible = () => {
            if (document.visibilityState === 'visible') scheduleReload()
        }
        document.addEventListener('visibilitychange', onVisible)
        const fallback = setInterval(reload, FALLBACK_REFRESH_MS)

        return () => {
            clearTimeout(timer.current)
            clearInterval(fallback)
            document.removeEventListener('visibilitychange', onVisible)
            supabase.removeChannel(channel)
        }
    }, [enabled, reload, tablesKey])

    return { data, isLoading, isLive, lastUpdated, reload }
}
