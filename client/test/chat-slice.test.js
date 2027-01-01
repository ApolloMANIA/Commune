import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createChatSlice } from '../src/store/slices/chat-slice.js'

const KEY = 'commune_direct_messages_me'
const stored = new Map()
globalThis.window = globalThis
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
})

const createStore = () => {
  const state = { userInfo: { id: 'me' } }
  Object.assign(state, createChatSlice((patch) => Object.assign(state, patch), () => state))
  return state
}
const savedIds = () => JSON.parse(stored.get(KEY)).map((c) => c._id)

test('a message before the chat list is loaded keeps the saved chats', () => {
  stored.set(KEY, JSON.stringify([{ _id: 'alice' }, { _id: 'bob' }]))
  const store = createStore() // fresh page load on /profile, where nothing calls loadDirectMessages

  store.pinDirectMessage({ _id: 'carol' })

  assert.deepEqual(savedIds(), ['carol', 'alice', 'bob'])
  assert.deepEqual(store.directMessages.map((c) => c._id), ['carol', 'alice', 'bob'])
})

test('a message from a saved chat moves it to the top without a duplicate', () => {
  stored.set(KEY, JSON.stringify([{ _id: 'alice' }, { _id: 'bob' }]))

  createStore().pinDirectMessage({ _id: 'bob' })

  assert.deepEqual(savedIds(), ['bob', 'alice'])
})
