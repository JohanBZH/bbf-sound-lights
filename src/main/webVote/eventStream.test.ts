import { createServer, type Server, type ServerResponse } from 'http'
import type { AddressInfo } from 'net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eventName, openEventStream, takeEvents } from './eventStream'

describe('takeEvents', () => {
  it('cuts whole events at the empty lines and keeps the unfinished one', () => {
    expect(
      takeEvents('retry: 2000\n\nid: 4\nevent: state\ndata: {"version":4}\n\nid: 5\nev')
    ).toEqual({
      events: ['retry: 2000', 'id: 4\nevent: state\ndata: {"version":4}'],
      rest: 'id: 5\nev'
    })
  })

  it('accepts the other line ending, and has nothing to give before an event is whole', () => {
    expect(takeEvents('event: state\r\ndata: 1\r\n\r\n')).toEqual({
      events: ['event: state\r\ndata: 1'],
      rest: ''
    })
    expect(takeEvents('event: sta')).toEqual({ events: [], rest: 'event: sta' })
  })
})

describe('eventName', () => {
  it('reads the event line', () => {
    expect(eventName('id: 4\nevent: state\ndata: {"version":4}')).toBe('state')
  })

  it('calls an event without a name a message, and a comment nothing', () => {
    expect(eventName('data: hello')).toBe('message')
    expect(eventName(': ping')).toBeNull()
  })
})

// A server that streams what the test tells it to, to read with real sockets.
describe('openEventStream', () => {
  let server: Server
  let url: string
  let responses: ServerResponse[]
  let seenHeaders: Record<string, string | string[] | undefined>
  let refuseWith: number | null

  beforeEach(async () => {
    responses = []
    refuseWith = null
    server = createServer((request, response) => {
      seenHeaders = request.headers
      if (refuseWith !== null) {
        response.writeHead(refuseWith).end()
        return
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write('retry: 2000\n\n')
      responses.push(response)
    })
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/events`
  })

  afterEach(async () => {
    for (const response of responses) response.destroy()
    await new Promise((closed) => server.close(closed))
  })

  const until = async (test: () => boolean): Promise<void> => {
    const deadline = Date.now() + 3000
    while (!test()) {
      if (Date.now() > deadline) throw new Error('timed out')
      await new Promise((wait) => setTimeout(wait, 10))
    }
  }

  function open(idleMs?: number): { states: number; ends: (number | null)[]; close: () => void } {
    const seen = { states: 0, ends: [] as (number | null)[], close: () => {} }
    seen.close = openEventStream({
      fetchImpl: fetch,
      url,
      token: 'the-session',
      onState: () => seen.states++,
      onEnd: (status) => seen.ends.push(status),
      idleMs
    })
    return seen
  }

  it('sends the session in a header and reports each state event, even cut in two', async () => {
    const seen = open()
    await until(() => responses.length === 1)
    expect(seenHeaders.authorization).toBe('Bearer the-session')
    expect(seenHeaders.accept).toBe('text/event-stream')

    responses[0].write('id: 1\nevent: state\ndata: {"version":1}\n\n')
    await until(() => seen.states === 1)

    responses[0].write(': ping\n\nid: 2\neve')
    await new Promise((wait) => setTimeout(wait, 50))
    expect(seen.states).toBe(1)
    responses[0].write('nt: state\ndata: {"version":2}\n\n')
    await until(() => seen.states === 2)

    expect(seen.ends).toEqual([])
    seen.close()
  })

  it('says so when the service cuts the stream, once', async () => {
    const seen = open()
    await until(() => responses.length === 1)
    responses[0].end()
    await until(() => seen.ends.length === 1)
    expect(seen.ends).toEqual([null])
  })

  it('reports a refusal with its status', async () => {
    refuseWith = 401
    const seen = open()
    await until(() => seen.ends.length === 1)
    expect(seen.ends).toEqual([401])
    expect(seen.states).toBe(0)
  })

  it('gives up on a stream that has gone silent', async () => {
    const seen = open(80)
    await until(() => responses.length === 1)
    await until(() => seen.ends.length === 1)
    expect(seen.ends).toEqual([null])
  })

  it('stays open while pings arrive, and is not told of an end it asked for', async () => {
    const seen = open(120)
    await until(() => responses.length === 1)
    for (let i = 0; i < 5; i++) {
      await new Promise((wait) => setTimeout(wait, 50))
      responses[0].write(': ping\n\n')
    }
    expect(seen.ends).toEqual([])
    seen.close()
    await new Promise((wait) => setTimeout(wait, 200))
    expect(seen.ends).toEqual([])
  })
})
