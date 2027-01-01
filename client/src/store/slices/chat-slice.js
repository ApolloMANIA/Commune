const DM_STORAGE_KEY = 'commune_direct_messages'

const loadDirectMessages = (userId) => {
  if (!userId || typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(`${DM_STORAGE_KEY}_${userId}`)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

const saveDirectMessages = (userId, contacts) => {
  if (!userId || typeof window === 'undefined') return
  try {
    localStorage.setItem(`${DM_STORAGE_KEY}_${userId}`, JSON.stringify(contacts))
  } catch {
    // ignore quota / private mode
  }
}

const normalizeContact = (contact) => {
  if (!contact) return null
  const id = contact._id || contact.id
  if (!id) return null
  return {
    _id: id,
    email: contact.email,
    firstname: contact.firstname,
    lastname: contact.lastname,
    image: contact.image,
    color: contact.color,
  }
}

const normalizeMessage = (message) => ({
  ...message,
  sender: message.sender._id || message.sender,
  recipient: message.recipient._id || message.recipient,
})

export const createChatSlice = (set, get) => ({
  selectedChatType: undefined,
  selectedChatData: undefined,
  selectedChatMessages: [],
  directMessages: [],
  setSelectedChatType: (selectedChatType) => set({ selectedChatType }),
  setSelectedChatData: (selectedChatData) => set({ selectedChatData }),
  setSelectedChatMessages: (selectedChatMessages) =>
    set({ selectedChatMessages }),
  loadDirectMessages: (userId) => {
    set({ directMessages: loadDirectMessages(userId) })
  },
  pinDirectMessage: (contact) => {
    const normalized = normalizeContact(contact)
    if (!normalized) return

    const { userInfo } = get()
    const userId = userInfo?.id || userInfo?._id
    const next = [
      normalized,
      // The saved list, because the store is empty until the chat page loads it.
      ...loadDirectMessages(userId).filter((c) => c._id !== normalized._id),
    ]
    set({ directMessages: next })
    saveDirectMessages(userId, next)
  },
  closeChat: () =>
    set({
      selectedChatType: undefined,
      selectedChatData: undefined,
      selectedChatMessages: [],
    }),
  addMessage: (message) => {
    const normalized = normalizeMessage(message)
    const { selectedChatMessages } = get()
    if (selectedChatMessages.some((m) => m._id === normalized._id)) return
    set({ selectedChatMessages: [...selectedChatMessages, normalized] })
  },
  // Swap an optimistic message for the saved one, or mark it as failed.
  settleMessage: (tempId, saved) =>
    set(({ selectedChatMessages }) => ({
      selectedChatMessages: selectedChatMessages
        .filter((m) => !saved || m._id !== saved._id)
        .map((m) => {
          if (m._id !== tempId) return m
          return saved ? normalizeMessage(saved) : { ...m, status: 'failed' }
        }),
    })),
  // Keep unsent messages and anything that arrived while the page was loading.
  setLatestMessages: (page) =>
    set(({ selectedChatMessages }) => {
      const lastId = page.length ? page[page.length - 1]._id : ''
      return {
        selectedChatMessages: [
          ...page,
          ...selectedChatMessages.filter((m) => m.status || m._id > lastId),
        ],
      }
    }),
  prependMessages: (page) =>
    set(({ selectedChatMessages }) => ({
      selectedChatMessages: [...page, ...selectedChatMessages],
    })),
  markMessagesRead: (contactId, readAt) =>
    set(({ selectedChatMessages }) => ({
      selectedChatMessages: selectedChatMessages.map((m) =>
        m.recipient === contactId && !m.readAt && !m.status
          ? { ...m, readAt }
          : m
      ),
    })),
  onlineUsers: [],
  setOnlineUsers: (onlineUsers) => set({ onlineUsers }),
  setUserOnline: (userId, online) =>
    set(({ onlineUsers }) => {
      const others = onlineUsers.filter((id) => id !== userId)
      return { onlineUsers: online ? [...others, userId] : others }
    }),
})
