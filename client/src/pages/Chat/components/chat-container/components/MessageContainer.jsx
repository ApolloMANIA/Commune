import { useAppstore } from '@/store'
import { useSocket } from '@/context/SocketContext'
import { apiClient } from '@/lib/apiClient'
import { MESSAGE_ROUTES } from '@/utils/constants'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

const fetchMessages = async (contactId, before) => {
  const { data } = await apiClient.get(`${MESSAGE_ROUTES}/${contactId}`, {
    params: { before },
    withCredentials: true,
  })
  return data
}

const statusLabel = ({ status, readAt }) => {
  if (status === 'sending') return 'Sending…'
  if (status === 'failed') return 'Not sent'
  return readAt ? 'Read' : 'Sent'
}

const MessageContainer = () => {
  const scrollRef = useRef(null)
  const listRef = useRef(null)
  const socket = useSocket()
  const [hasMore, setHasMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const {
    selectedChatData,
    selectedChatMessages,
    setSelectedChatMessages,
    setLatestMessages,
    prependMessages,
    userInfo,
  } = useAppstore()
  const contactId = selectedChatData._id
  const newestId = selectedChatMessages[selectedChatMessages.length - 1]?._id
  const hasUnread = selectedChatMessages.some(
    (m) => m.sender === contactId && !m.readAt
  )

  useEffect(() => {
    setSelectedChatMessages([])
    setHasMore(false)
  }, [contactId, setSelectedChatMessages])

  // Join and load on open, and again after a reconnect to pick up missed messages.
  useEffect(() => {
    if (!socket) return
    let stale = false
    const openChat = async () => {
      socket.emit('joinChat', contactId)
      try {
        const page = await fetchMessages(contactId)
        if (stale) return
        setLatestMessages(page.messages)
        setHasMore(page.hasMore)
      } catch {
        if (!stale) toast.error('Could not load messages')
      }
    }
    if (socket.connected) openChat()
    socket.on('connect', openChat)
    return () => {
      stale = true
      socket.off('connect', openChat)
      socket.emit('leaveChat', contactId)
    }
  }, [socket, contactId, setLatestMessages])

  useEffect(() => {
    if (!socket || !hasUnread) return
    const markRead = () => {
      if (document.visibilityState === 'visible') socket.emit('markRead', contactId)
    }
    markRead()
    document.addEventListener('visibilitychange', markRead)
    return () => document.removeEventListener('visibilitychange', markRead)
  }, [socket, contactId, hasUnread, newestId])

  // Follow new messages, but stay put when older ones are added above.
  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [newestId])

  const loadOlder = async () => {
    setLoadingOlder(true)
    try {
      const page = await fetchMessages(contactId, selectedChatMessages[0]._id)
      if (useAppstore.getState().selectedChatData?._id !== contactId) return
      const list = listRef.current
      const fromBottom = list.scrollHeight - list.scrollTop
      prependMessages(page.messages)
      setHasMore(page.hasMore)
      requestAnimationFrame(() => {
        list.scrollTop = list.scrollHeight - fromBottom
      })
    } catch {
      toast.error('Could not load older messages')
    } finally {
      setLoadingOlder(false)
    }
  }

  const renderMessages = () => {
    return selectedChatMessages.map((message) => {
      const isSentByMe =
        message.sender === userInfo.id ||
        message.sender === userInfo._id ||
        message.sender?._id === userInfo.id

      return (
        <div
          key={message._id || `${message.timestamp}-${message.content}`}
          className={`flex ${isSentByMe ? 'justify-end' : 'justify-start'} mb-3`}
        >
          <div
            className={`max-w-[70%] break-words rounded-lg px-4 py-2 text-sm ${
              isSentByMe
                ? 'bg-[#8417ff]/5 text-white'
                : 'bg-[#2a2b33] text-white'
            }`}
          >
            {message.messageType === 'text' && <p>{message.content}</p>}
            {message.timestamp && (
              <span className="mt-1 block text-[10px] text-gray-400">
                {new Date(message.timestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {isSentByMe && ` · ${statusLabel(message)}`}
              </span>
            )}
          </div>
        </div>
      )
    })
  }

  return (
    <div
      ref={listRef}
      className="flex-1 overflow-y-auto scrollbar-hidden p-4 px-8 md:w-[65vw]"
    >
      {hasMore && (
        <button
          type="button"
          onClick={loadOlder}
          disabled={loadingOlder}
          className="mx-auto mb-4 block text-xs text-neutral-400 hover:text-white"
        >
          {loadingOlder ? 'Loading…' : 'Load older messages'}
        </button>
      )}
      {renderMessages()}
      <div ref={scrollRef} />
    </div>
  )
}

export default MessageContainer
