import { deepStrictEqual, match, ok, rejects, strictEqual } from 'node:assert'
import { createClient } from '@supabase/supabase-js'
import { createHandler } from './http.ts'
import { openApi } from './openapi.ts'
import { toolNames, tools } from './tools.ts'

const user = '934b13e3-2896-49af-b7e3-580ad988e622'
const goal = '035a6c6a-1235-40d7-807d-81c07a4b2531'
const entry = '73af9aab-d34c-4ecd-9f86-fc6356eb60fa'
const base = 'https://example.supabase.co'
const publicUrl = `${base}/functions/v1/tracker-agent`
const authIssuer = `${base}/auth/v1`
const now = new Date('2026-12-07T02:59:59Z')
const token = 'trk_' + 'A'.repeat(43)

function mockDb(mock: (url: URL, request: Request) => Response | Promise<Response>) {
  return createClient(base, 'mock-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const request = new Request(input, init)
        return Promise.resolve(mock(new URL(request.url), request))
      },
    },
  })
}

Deno.test('list and log goal scope reads by owner and use the local ISO week', async () => {
  const db = mockDb(async (url, request) => {
    switch (url.pathname) {
      case '/rest/v1/goals': {
        strictEqual(url.searchParams.get('user_id'), `eq.${user}`)
        const row = {
          id: goal,
          title: 'Entrenar',
          period: 'weekly',
          mode: 'counter',
          target_count: 3,
          active: true,
        }
        return Response.json([row])
      }
      case '/rest/v1/goal_logs':
        strictEqual(url.searchParams.get('user_id'), `eq.${user}`)
        match(url.searchParams.get('period_key') ?? '', /2026-W49/)
        return Response.json([{ goal_id: goal, period_key: '2026-W49', count: 2 }])
      case '/rest/v1/rpc/tracker_agent_log_goal':
        deepStrictEqual(await request.json(), {
          p_user_id: user,
          p_goal_id: goal,
          p_period_key: '2026-W49',
          p_count: 3,
        })
        return Response.json(entry)
      default:
        throw new Error(`Unexpected query ${url.pathname}`)
    }
  })
  const ctx = { db, userId: user, now }
  const listed = await tools.list_goals.execute(ctx, {})
  strictEqual(listed.items[0].count, 2)
  strictEqual(listed.items[0].done, false)
  const logged = await tools.log_goal.execute(ctx, { goal_id: goal, count: 3 })
  deepStrictEqual(logged, { id: entry, goal_id: goal, period_key: '2026-W49', count: 3 })
})

Deno.test('invalid dates, ambiguous selection and malformed sets fail before accessing the database', async () => {
  let requests = 0
  const ctx = {
    db: mockDb(() => {
      requests++
      return Response.json(null)
    }),
    userId: user,
    now,
  }
  for (
    const test of [
      () => tools.get_training_plan.execute(ctx, { week_start: '2026-12-08' }),
      () => tools.get_goal_history.execute(ctx, { goal_id: goal, title: 'Entrenar' }),
      () => tools.log_goal.execute(ctx, { title: 'Entrenar', date: '2026-02-30' }),
      () =>
        tools.log_workout.execute(ctx, {
          performed_on: '2026-12-07',
          exercises: [{ exercise: 'Sentadilla', sets: [{ rpe: 11 }] }],
        }),
    ]
  ) await rejects(test, { status: 400 })
  strictEqual(requests, 0)
})

Deno.test('meal queries use inclusive local dates and owner; deletes are user-scoped', async () => {
  const db = mockDb((url, request) => {
    strictEqual(url.pathname, '/rest/v1/meal_logs')
    strictEqual(url.searchParams.get('user_id'), `eq.${user}`)
    if (request.method === 'DELETE') {
      strictEqual(url.searchParams.get('id'), `eq.${entry}`)
      return Response.json([])
    }
    deepStrictEqual(url.searchParams.getAll('eaten_at'), [
      'gte.2026-12-06T03:00:00.000Z',
      'lt.2026-12-07T03:00:00.000Z',
    ])
    return Response.json([{ id: entry }])
  })
  const ctx = { db, userId: user, now }
  const meals = await tools.list_meals.execute(ctx, { from: '2026-12-06', to: '2026-12-06' })
  strictEqual(meals.items.length, 1)
  await rejects(() => tools.delete_meal_log.execute(ctx, { id: entry }), { status: 404 })
})

Deno.test('workout and plan use one owner-bound RPC per write; plan edits forward the expected ID', async () => {
  const ctx = {
    db: mockDb(async (url, request) => {
      const body = await request.json()
      strictEqual(body.p_user_id, user)
      if (url.pathname.endsWith('/tracker_agent_log_workout')) {
        strictEqual(body.p_plan_id, goal)
        deepStrictEqual(body.p_sets, [
          { exercise: 'Sentadilla', set_number: 1, reps: 8, weight_kg: 40 },
          { exercise: 'Sentadilla', set_number: 2, reps: 8, weight_kg: 42 },
        ])
      } else {
        strictEqual(url.pathname, '/rest/v1/rpc/tracker_agent_save_plan')
        strictEqual(body.p_check_expected, true)
        strictEqual(body.p_expected_plan_id, null)
        strictEqual(body.p_kind, 'training')
      }
      return Response.json(entry)
    }),
    userId: user,
    now,
  }
  const session = await tools.log_workout.execute(ctx, {
    performed_on: '2026-12-06',
    plan_id: goal,
    exercises: [{ exercise: 'Sentadilla', sets: [{ reps: 8, weight_kg: 40 }, { reps: 8, weight_kg: 42 }] }],
  })
  strictEqual(session.set_count, 2)
  const plan = await tools.upsert_training_plan.execute(ctx, {
    week_start: '2026-12-07',
    expected_plan_id: null,
    title: 'Semana',
    items: [],
  })
  strictEqual(plan.id, entry)
})

Deno.test('meal photo accepts an Actions reference only from the file origin and stores it under the caller', async () => {
  let fetches = 0
  let path = ''
  const ctx = {
    db: mockDb(async (url, request) => {
      if (url.pathname.includes('/storage/v1/')) {
        match(url.pathname, new RegExp(`/meal-photos/${user}/[a-f0-9-]+\\.jpg$`))
        path = url.pathname.split('/meal-photos/')[1]
        strictEqual(request.headers.get('content-type'), 'image/jpeg')
        return Response.json({ Key: `meal-photos/${path}`, Id: entry })
      }
      strictEqual(url.pathname, '/rest/v1/meal_logs')
      const body = await request.json()
      strictEqual(body.user_id, user)
      strictEqual(body.photo_path, path)
      strictEqual(body.source, 'agent')
      return Response.json({ id: body.id, photo_path: path, eaten_at: body.eaten_at })
    }),
    userId: user,
    now,
    fetchPhoto: ((input, init) => {
      fetches++
      strictEqual(String(input), 'https://files.oaiusercontent.com/file-test')
      strictEqual(init?.redirect, 'error')
      return Promise.resolve(new Response(Uint8Array.of(0xff, 0xd8, 0xff, 0xff, 0xd9)))
    }) as typeof fetch,
  }
  const ref = { name: 'foto.jpg', id: 'file-test', mime_type: 'image/jpeg' }
  await rejects(() =>
    tools.log_meal.execute(ctx, {
      description: 'Almuerzo',
      openaiFileIdRefs: [{ ...ref, download_link: 'https://example.com/photo.jpg' }],
    }), { status: 400 })
  strictEqual(fetches, 0)
  const result = await tools.log_meal.execute(ctx, {
    description: 'Almuerzo',
    openaiFileIdRefs: [{ ...ref, download_link: 'https://files.oaiusercontent.com/file-test' }],
  })
  strictEqual(result?.photo_path, path)
  strictEqual(fetches, 1)
})

Deno.test('meal links an existing JPEG from its owner and keeps it if insert fails', async () => {
  const photo = `${user}/${entry}.jpg`
  const visited: string[] = []
  let exists = true
  let rejectInsert = false
  const ctx = {
    db: mockDb(async (url, request) => {
      visited.push(`${request.method} ${url.pathname}`)
      if (url.pathname === `/storage/v1/object/info/meal-photos/${photo}`) {
        return exists
          ? Response.json({ name: photo, metadata: { mimetype: 'image/jpeg' } })
          : Response.json({ message: 'Object not found', code: 'NoSuchKey' }, { status: 404 })
      }
      strictEqual(url.pathname, '/rest/v1/meal_logs')
      const body = await request.json()
      strictEqual(body.photo_path, photo)
      return rejectInsert
        ? Response.json({ code: '23505', message: 'Duplicate' }, { status: 409 })
        : Response.json({ id: body.id, photo_path: photo, eaten_at: body.eaten_at })
    }),
    userId: user,
    now,
  }
  for (const path of [`${goal}/${entry}.jpg`, `${user}/${entry}.png`, `${user}/../${entry}.jpg`]) {
    await rejects(() => tools.log_meal.execute(ctx, { description: 'Almuerzo', photo_path: path }), {
      status: 400,
    })
  }
  deepStrictEqual(visited, [])
  const input = { description: 'Almuerzo', photo_path: photo }
  strictEqual((await tools.log_meal.execute(ctx, input))?.photo_path, photo)
  exists = false
  await rejects(() => tools.log_meal.execute(ctx, input), { status: 422 })
  exists = true
  rejectInsert = true
  await rejects(() => tools.log_meal.execute(ctx, input), { status: 409 })
  deepStrictEqual(visited, [
    `GET /storage/v1/object/info/meal-photos/${photo}`,
    'POST /rest/v1/meal_logs',
    `GET /storage/v1/object/info/meal-photos/${photo}`,
    `GET /storage/v1/object/info/meal-photos/${photo}`,
    'POST /rest/v1/meal_logs',
  ])
})

Deno.test('OpenAPI advertises uploaded photos alongside Actions file IDs and confirmation', () => {
  const spec = openApi(publicUrl)
  strictEqual(spec.openapi, '3.1.0')
  strictEqual(spec.servers[0].url, publicUrl)
  strictEqual(Object.keys(spec.paths).length, toolNames.length)
  const meal = spec.paths['/log_meal'].post
  strictEqual(meal['x-openai-isConsequential'], true)
  const photo = meal.requestBody?.content['application/json'].schema.properties?.openaiFileIdRefs
  ok(photo && typeof photo === 'object')
  deepStrictEqual(photo.items, { type: 'string' })
  const photoPath = meal.requestBody?.content['application/json'].schema.properties?.photo_path
  ok(photoPath && typeof photoPath === 'object')
  strictEqual(photoPath.type, 'string')
  ok(!JSON.stringify(spec).includes('/$defs/'))
})

Deno.test('HTTP hashes the exact token, checks revocation and updates last_used_at; MCP shares tools', async () => {
  let touches = 0
  let revoked = false
  const expectedHash = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('')
  const db = mockDb(async (url, request) => {
    if (url.pathname === '/rest/v1/goals') {
      strictEqual(url.searchParams.get('user_id'), `eq.${user}`)
      return Response.json([])
    }
    strictEqual(url.pathname, '/rest/v1/agent_tokens')
    strictEqual(url.searchParams.get('revoked_at'), 'is.null')
    if (request.method === 'GET') {
      strictEqual(url.searchParams.get('token_hash'), `eq.${expectedHash}`)
    } else {
      strictEqual(url.searchParams.get('id'), `eq.${entry}`)
      strictEqual(url.searchParams.get('user_id'), `eq.${user}`)
      deepStrictEqual(await request.json(), { last_used_at: now.toISOString() })
      touches++
    }
    const result = { id: entry, user_id: user }
    return Response.json(request.method === 'GET' ? (revoked ? [] : [result]) : result)
  })
  const handler = createHandler({ db, publicUrl, authIssuer, now: () => now })
  const auth = { authorization: `Bearer ${token}` }
  const read = await handler(
    new Request(`${publicUrl}/list_goals?limit=2`, {
      headers: { ...auth, origin: 'https://chatgpt.com' },
    }),
  )
  strictEqual(read.status, 200)
  strictEqual(read.headers.get('access-control-allow-origin'), 'https://chatgpt.com')

  const mcp = async (method: string, params: object) => {
    const response = await handler(
      new Request(`${publicUrl}/mcp`, {
        method: 'POST',
        headers: {
          ...auth,
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          'mcp-protocol-version': '2025-11-25',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      }),
    )
    strictEqual(response.status, 200)
    return (await response.json()).result
  }
  const init = await mcp('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  })
  strictEqual(init.serverInfo.name, 'Tracker')
  const listed = await mcp('tools/list', {})
  strictEqual(listed.tools.length, toolNames.length)
  strictEqual(
    listed.tools.find((tool: { name: string }) => tool.name === 'log_meal').inputSchema.properties
      .openaiFileIdRefs,
    undefined,
  )
  const result = await mcp('tools/call', { name: 'list_goals', arguments: {} })
  deepStrictEqual(JSON.parse(result.content[0].text), { items: [], next_offset: null })
  strictEqual(touches, 4)

  revoked = true
  const denied = await handler(new Request(`${publicUrl}/list_goals`, { headers: auth }))
  strictEqual(denied.status, 401)
  strictEqual(touches, 4)
})

Deno.test('OAuth advertises the protected resource and rejects other clients and audiences', async () => {
  const db = mockDb(() => Response.json([]))
  let aud = 'authenticated'
  let client = 'other'
  db.auth.getClaims = (() =>
    Promise.resolve({
      error: null,
      data: {
        claims: {
          aud,
          client_id: client,
          sub: user,
          role: 'authenticated',
          iss: authIssuer,
          exp: now.getTime() / 1000 + 3600,
        },
      },
    })) as unknown as typeof db.auth.getClaims
  const handler = createHandler({ db, publicUrl, authIssuer, oauthClientId: 'chatgpt', now: () => now })
  const request = (path: string) =>
    handler(
      new Request(`${publicUrl}${path}`, {
        headers: { authorization: 'Bearer a.b.c', accept: 'application/json, text/event-stream' },
      }),
    )
  const resource = `${publicUrl}/mcp`
  const metadata = await request('/oauth-protected-resource')
  strictEqual((await metadata.json()).resource, resource)
  const wrongAudience = await request('/mcp')
  strictEqual(wrongAudience.status, 401)
  match(wrongAudience.headers.get('www-authenticate') ?? '', /resource_metadata=/)
  aud = resource
  strictEqual((await request('/mcp')).status, 401)
  client = 'chatgpt'
  strictEqual((await request('/mcp')).status, 405) // Auth passes. GET streaming is unsupported in stateless JSON mode.
  strictEqual((await request('/list_goals')).status, 401)
})
