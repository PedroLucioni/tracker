declare module 'proper-lockfile' {
  export function lock(path: string, options: {
    realpath: boolean
    stale: number
    update: number
    retries: number | { retries: number; minTimeout: number; maxTimeout: number; randomize: boolean }
  }): Promise<() => Promise<void>>
}
