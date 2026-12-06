import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import lockfile from 'proper-lockfile'

export async function readOptional(path: string) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

export async function writeAtomic(path: string, contents: string) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function withFileLock<T>(
  directory: string,
  name: string,
  action: () => Promise<T>,
  wait = true,
) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const release = await lockfile.lock(join(directory, name), {
    realpath: false,
    stale: 60_000,
    update: 10_000,
    retries: wait ? { retries: 100, minTimeout: 50, maxTimeout: 250, randomize: true } : 0,
  })
  try {
    return await action()
  } finally {
    await release()
  }
}
