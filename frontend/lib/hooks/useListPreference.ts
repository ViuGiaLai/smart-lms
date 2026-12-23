'use client'

import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

// SessionBoundary remounts routes and replaces the client when the account
// or role changes. Keep just the list controls, never the fetched rows.
const preferences = new WeakMap<QueryClient, Map<string,string>>()

export function useListPreference<T extends string = string>(key:string, initial:T) {
  const client = useQueryClient()
  const [value, setValue] = useState<T>(()=> (preferences.get(client)?.get(key) as T | undefined) ?? initial)
  useEffect(()=>{
    let map = preferences.get(client)
    if (!map) {
      map = new Map()
      preferences.set(client,map)
    }
    if (value === initial) map.delete(key)
    else map.set(key,value)
  },[client,initial,key,value])
  return [value,setValue] as const
}
