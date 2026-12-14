import { Link, NavLink } from 'react-router'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import CircularProgress from '@mui/material/CircularProgress'
import Typography from '@mui/material/Typography'
import AddIcon from '@mui/icons-material/Add'
import { useConversations } from '../../../hooks/chat/useChat.ts'
import { radius } from '../../../theme/tokens.ts'
import { groupConversations } from '../groupConversations.ts'

interface ConversationListProps {
  /** Called when the user opens a conversation or starts a new one (the drawer closes). */
  onPick?: () => void
}

/** "New conversation" and the user's past conversations, grouped by last activity. */
export default function ConversationList({ onPick }: ConversationListProps) {
  const conversations = useConversations()
  const groups = groupConversations(conversations.data ?? [])

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ p: 2, pb: 1 }}>
        <Button component={Link} to="/chat/new" onClick={onPick} variant="outlined" startIcon={<AddIcon />} fullWidth>
          New conversation
        </Button>
      </Box>
      <Box component="nav" aria-label="Conversations" sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, pb: 2 }}>
        {conversations.isPending ? (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 4 }}>
            <CircularProgress size={24} aria-label="Loading conversations" />
          </Box>
        ) : conversations.isError ? (
          <Alert
            severity="error"
            sx={{ mt: 1 }}
            action={
              <Button color="inherit" size="small" onClick={() => void conversations.refetch()}>
                Retry
              </Button>
            }
          >
            {conversations.error.messages.join(' ')}
          </Alert>
        ) : groups.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 2 }}>
            Your conversations will appear here.
          </Typography>
        ) : (
          groups.map((group) => (
            <Box key={group.label} component="section" aria-label={group.label} sx={{ pt: 1.5 }}>
              <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, pb: 0.5 }}>
                {group.label}
              </Typography>
              {group.conversations.map((conversation) => (
                <ButtonBase
                  key={conversation.id}
                  component={NavLink}
                  to={`/chat/${conversation.id}`}
                  onClick={onPick}
                  title={conversation.title}
                  sx={{
                    display: 'block',
                    width: '100%',
                    px: 1.5,
                    py: 1,
                    borderRadius: radius.control,
                    color: 'brand.950',
                    fontSize: '0.9375rem',
                    textAlign: 'left',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    transition: 'background-color 150ms',
                    '&:hover': { bgcolor: 'brand.100' },
                    '&.active': { bgcolor: 'brand.200', color: 'brand.900', fontWeight: 500 },
                  }}
                >
                  {conversation.title || 'New conversation'}
                </ButtonBase>
              ))}
            </Box>
          ))
        )}
      </Box>
    </Box>
  )
}
