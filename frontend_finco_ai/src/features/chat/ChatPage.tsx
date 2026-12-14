import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Container from '@mui/material/Container'
import Drawer from '@mui/material/Drawer'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import HistoryIcon from '@mui/icons-material/HistoryOutlined'
import {
  useAnswerProposal,
  useConversations,
  useCreateConversation,
  useMessages,
  useSendMessage,
} from '../../hooks/chat/useChat.ts'
import ChatInput from './components/ChatInput.tsx'
import ConversationList from './components/ConversationList.tsx'
import MessageList from './components/MessageList.tsx'

// /chat/new: a blank chat. It is only saved once its first message is sent.
const NEW = 'new'

export default function ChatPage() {
  const { conversationId: param } = useParams()
  const navigate = useNavigate()
  const isNew = param === NEW
  const conversationId = isNew ? undefined : param
  const [drawerOpen, setDrawerOpen] = useState(false)
  const conversations = useConversations()
  const messages = useMessages(conversationId)
  const createConversation = useCreateConversation()
  const sendMessage = useSendMessage()
  const answerProposal = useAnswerProposal()

  // /chat: go to the latest conversation.
  if (!param && conversations.data) {
    return <Navigate to={`/chat/${conversations.data[0]?.id ?? NEW}`} replace />
  }

  // One reply at a time, but the user may read other conversations meanwhile:
  // progress and errors show only in the conversation they belong to.
  const isBusy = sendMessage.isPending || answerProposal.isPending || createConversation.isPending
  const sendIsHere = Boolean(conversationId) && sendMessage.variables?.conversationId === conversationId
  const answerIsHere = Boolean(conversationId) && answerProposal.variables?.conversationId === conversationId
  const error =
    (sendIsHere ? sendMessage.error : null) ??
    (answerIsHere ? answerProposal.error : null) ??
    (isNew ? createConversation.error : null)
  const canSend = !isBusy && (isNew || messages.isSuccess)
  const title = conversations.data?.find((conversation) => conversation.id === conversationId)?.title

  async function send(text: string) {
    const content = text.trim()
    if (!content || !canSend) return
    answerProposal.reset()
    let id = conversationId
    if (!id) {
      try {
        id = (await createConversation.mutateAsync()).id
      } catch {
        return // Shown through createConversation.error.
      }
      void navigate(`/chat/${id}`, { replace: true })
    }
    sendMessage.mutate({ conversationId: id, content, clientId: crypto.randomUUID() })
  }

  function answer(accept: boolean) {
    if (!conversationId || isBusy) return
    sendMessage.reset()
    answerProposal.mutate({ conversationId, accept })
  }

  // Without an id in the URL, the conversation list decides where to go.
  const loading = param ? messages : conversations

  return (
    <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
      <Box
        component="aside"
        sx={{ display: { xs: 'none', md: 'block' }, width: 280, flexShrink: 0, borderRight: 1, borderColor: 'brand.200' }}
      >
        <ConversationList />
      </Box>
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        sx={{ display: { md: 'none' } }}
        slotProps={{ paper: { sx: { width: 300, maxWidth: '85vw', bgcolor: 'background.default' } } }}
      >
        <ConversationList onPick={() => setDrawerOpen(false)} />
      </Drawer>
      <Container
        maxWidth="md"
        sx={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', py: { xs: 2, sm: 3 }, gap: 2 }}
      >
        <Stack direction="row" sx={{ display: { md: 'none' }, alignItems: 'center', gap: 2 }}>
          <Button startIcon={<HistoryIcon />} size="small" onClick={() => setDrawerOpen(true)} sx={{ flexShrink: 0 }}>
            Conversations
          </Button>
          <Typography variant="body2" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
            {title}
          </Typography>
        </Stack>
        {!isNew && loading.isError ? (
          <Box sx={{ flex: 1 }}>
            <Alert
              severity="error"
              action={
                <Button color="inherit" size="small" onClick={() => void loading.refetch()}>
                  Retry
                </Button>
              }
            >
              {loading.error.messages.join(' ')}
            </Alert>
          </Box>
        ) : !isNew && loading.isPending ? (
          <Box sx={{ flex: 1, display: 'grid', placeItems: 'center' }}>
            <CircularProgress aria-label="Loading conversation" />
          </Box>
        ) : (
          <MessageList
            key={`messages-${param}`}
            messages={messages.data ?? []}
            isSending={sendIsHere && sendMessage.isPending}
            isAnswering={answerIsHere && answerProposal.isPending}
            onPickExample={(text) => void send(text)}
            onAnswerProposal={answer}
          />
        )}
        {error && (
          <Alert
            severity="error"
            onClose={() => {
              sendMessage.reset()
              answerProposal.reset()
              createConversation.reset()
            }}
          >
            {error.messages.join(' ')}
          </Alert>
        )}
        {/* Keyed, so a draft never carries over to another conversation. */}
        <ChatInput key={`input-${param}`} disabled={!canSend} onSend={(text) => void send(text)} />
      </Container>
    </Box>
  )
}
