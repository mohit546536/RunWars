import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Modal,
  Alert,
  Animated,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { useAuth } from '../../context/AuthContext';
import { aiApi } from '../../services/api';
import {
  AiChatConversation,
  AiChatMessage,
  aiChatStorage,
  buildRecentContextMessages,
  createConversation,
  createMessage,
  deriveConversationTitle,
  resolvePendingReplyTarget,
} from '../../services/aiChatStorage';
import { AiMarkdownText } from '../../components/ai/AiMarkdownText';

type Props = NativeStackScreenProps<RootStackParamList, 'AiCoach'>;

const MAX_MESSAGE_LENGTH = 1500;

const SUGGESTED_PROMPTS = [
  'How can I improve my running stamina?',
  'Create a beginner running plan.',
  'How can I improve my running speed?',
  'What should I eat before running?',
  'Analyze my recent running progress.',
];

function formatTimeShort(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatConversationDate(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(timestamp).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  });
}

const TypingIndicator: React.FC = () => {
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const animateDot = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, { toValue: 1, duration: 320, useNativeDriver: true }),
          Animated.timing(val, { toValue: 0.35, duration: 320, useNativeDriver: true }),
          Animated.delay(Math.max(0, 640 - delay)),
        ])
      );

    const a1 = animateDot(dot1, 0);
    const a2 = animateDot(dot2, 180);
    const a3 = animateDot(dot3, 360);
    a1.start();
    a2.start();
    a3.start();

    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [dot1, dot2, dot3]);

  return (
    <View style={[styles.messageRow, styles.aiRow]}>
      <View style={styles.aiAvatar}>
        <Ionicons name="sparkles" size={14} color="#0284C7" />
      </View>
      <View style={[styles.bubble, styles.aiBubble, styles.typingBubble]}>
        <Animated.View style={[styles.typingDot, { opacity: dot1 }]} />
        <Animated.View style={[styles.typingDot, { opacity: dot2 }]} />
        <Animated.View style={[styles.typingDot, { opacity: dot3 }]} />
        <Text style={styles.typingLabel}>Coach is thinking…</Text>
      </View>
    </View>
  );
};

export const AiCoachScreen: React.FC<Props> = ({ navigation }) => {
  const { user, token } = useAuth();
  const userId = String(user?.id || user?._id || 'anonymous');
  const firstName = user?.fullName?.trim().split(/\s+/)[0] || 'Runner';

  const [conversations, setConversations] = useState<AiChatConversation[]>([]);
  const [activeChat, setActiveChat] = useState<AiChatConversation>(() => createConversation());
  const [loadingStorage, setLoadingStorage] = useState(true);
  const [inputText, setInputText] = useState('');
  const [sendingChatIds, setSendingChatIds] = useState<Record<string, boolean>>({});
  const [errorByChatId, setErrorByChatId] = useState<
    Record<string, { message: string; prompt?: string } | undefined>
  >({});

  // History modal & rename modal state
  const [historyVisible, setHistoryVisible] = useState(false);
  const [renameTarget, setRenameTarget] = useState<AiChatConversation | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const listRef = useRef<FlatList<AiChatMessage> | null>(null);
  const mountedRef = useRef(true);
  const activeChatIdRef = useRef(activeChat.id);
  const activeUserIdRef = useRef(userId);
  const sendingChatIdsRef = useRef<Set<string>>(new Set());
  const deletedChatIdsRef = useRef<Set<string>>(new Set());

  const isSending = Boolean(sendingChatIds[activeChat.id]);
  const activeError = errorByChatId[activeChat.id];
  const errorMsg = activeError?.message || null;
  const lastFailedPrompt = activeError?.prompt || null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeChatIdRef.current = activeChat.id;
  }, [activeChat.id]);

  // Reset visible chat cleanly on account switch so prior user's conversation is never exposed
  useEffect(() => {
    if (activeUserIdRef.current !== userId) {
      activeUserIdRef.current = userId;
      const fresh = createConversation();
      activeChatIdRef.current = fresh.id;
      sendingChatIdsRef.current.clear();
      deletedChatIdsRef.current.clear();
      setActiveChat(fresh);
      setConversations([]);
      setInputText('');
      setSendingChatIds({});
      setErrorByChatId({});
      setHistoryVisible(false);
      setRenameTarget(null);
      setRenameDraft('');
      setLoadingStorage(true);
    }
  }, [userId]);

  const loadLocalHistory = useCallback(async () => {
    const requestUserId = userId;
    try {
      const saved = await aiChatStorage.listConversations(requestUserId);
      if (mountedRef.current && activeUserIdRef.current === requestUserId) {
        setConversations(saved);
      }
    } finally {
      if (mountedRef.current && activeUserIdRef.current === requestUserId) {
        setLoadingStorage(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    loadLocalHistory();
  }, [loadLocalHistory]);

  const scrollToEnd = useCallback(() => {
    setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 80);
  }, []);

  const handleNewChat = useCallback(() => {
    const fresh = createConversation();
    activeChatIdRef.current = fresh.id;
    setActiveChat(fresh);
    setInputText('');
    setHistoryVisible(false);
  }, []);

  const handleSelectConversation = useCallback((chat: AiChatConversation) => {
    activeChatIdRef.current = chat.id;
    setActiveChat(chat);
    setInputText('');
    setHistoryVisible(false);
    setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: false });
    }, 100);
  }, []);

  const handleSend = useCallback(
    async (rawPrompt?: string, isRetry = false) => {
      const prompt = (rawPrompt ?? inputText).trim();
      const targetChat = activeChat;
      const requestChatId = targetChat.id;
      const requestUserId = userId;

      if (!prompt || sendingChatIdsRef.current.has(requestChatId)) return;
      if (prompt.length > MAX_MESSAGE_LENGTH) {
        setErrorByChatId((prev) => ({
          ...prev,
          [requestChatId]: {
            message: `Please keep your message under ${MAX_MESSAGE_LENGTH} characters.`,
          },
        }));
        return;
      }
      if (!token) {
        setErrorByChatId((prev) => ({
          ...prev,
          [requestChatId]: {
            message: 'Please sign in again to chat with your AI Fitness Coach.',
          },
        }));
        return;
      }

      sendingChatIdsRef.current.add(requestChatId);
      setSendingChatIds((prev) => ({ ...prev, [requestChatId]: true }));
      setErrorByChatId((prev) => ({ ...prev, [requestChatId]: undefined }));
      if (!rawPrompt) {
        setInputText('');
      }

      const priorMessages = targetChat.messages;
      const alreadyHasPrompt =
        isRetry &&
        priorMessages.length > 0 &&
        priorMessages[priorMessages.length - 1].role === 'user' &&
        priorMessages[priorMessages.length - 1].text === prompt;

      const userMessage = alreadyHasPrompt
        ? priorMessages[priorMessages.length - 1]
        : createMessage('user', prompt);
      const messagesWithUser = alreadyHasPrompt ? priorMessages : [...priorMessages, userMessage];

      const updatedTitle =
        targetChat.messages.length === 0 || targetChat.title === 'New Chat'
          ? deriveConversationTitle(prompt)
          : targetChat.title;

      const optimisticChat: AiChatConversation = {
        ...targetChat,
        title: updatedTitle,
        updatedAt: Date.now(),
        messages: messagesWithUser,
      };

      if (activeChatIdRef.current === requestChatId && activeUserIdRef.current === requestUserId) {
        setActiveChat(optimisticChat);
        scrollToEnd();
      }

      try {
        const persisted = await aiChatStorage.saveConversation(requestUserId, optimisticChat);
        if (mountedRef.current && activeUserIdRef.current === requestUserId) {
          setConversations(persisted);
        }

        // Send only recent turns from the current conversation (never full multi-chat history)
        const historyForApi = buildRecentContextMessages(
          alreadyHasPrompt ? priorMessages.slice(0, -1) : priorMessages
        );

        const res = await aiApi.sendMessage(token, {
          message: prompt,
          history: historyForApi,
        });

        const decision = resolvePendingReplyTarget({
          requestUserId,
          activeUserId: activeUserIdRef.current,
          requestChatId,
          activeChatId: activeChatIdRef.current,
          isMounted: mountedRef.current,
          wasDeleted: deletedChatIdsRef.current.has(requestChatId),
        });

        if (!decision.shouldPersist) {
          return;
        }

        // Preserve any rename performed while the request was in flight
        const latestStored = await aiChatStorage.getConversation(requestUserId, requestChatId);
        const aiMessage = createMessage('assistant', res.reply);
        const completedChat: AiChatConversation = {
          ...optimisticChat,
          title: latestStored?.title || optimisticChat.title,
          updatedAt: Date.now(),
          messages: [...messagesWithUser, aiMessage],
        };

        const savedAfterReply = await aiChatStorage.saveConversation(requestUserId, completedChat);
        const postSaveDecision = resolvePendingReplyTarget({
          requestUserId,
          activeUserId: activeUserIdRef.current,
          requestChatId,
          activeChatId: activeChatIdRef.current,
          isMounted: mountedRef.current,
          wasDeleted: deletedChatIdsRef.current.has(requestChatId),
        });

        if (postSaveDecision.shouldUpdateConversationList) {
          setConversations(savedAfterReply);
        }
        if (postSaveDecision.shouldUpdateActiveChat) {
          setActiveChat(completedChat);
          scrollToEnd();
        }
      } catch (err: any) {
        if (
          mountedRef.current &&
          activeUserIdRef.current === requestUserId &&
          !deletedChatIdsRef.current.has(requestChatId)
        ) {
          setErrorByChatId((prev) => ({
            ...prev,
            [requestChatId]: {
              message:
                err?.message || 'Unable to reach AI Fitness Coach right now. Please try again.',
              prompt,
            },
          }));
        }
      } finally {
        sendingChatIdsRef.current.delete(requestChatId);
        if (mountedRef.current && activeUserIdRef.current === requestUserId) {
          setSendingChatIds((prev) => {
            if (!prev[requestChatId]) return prev;
            const next = { ...prev };
            delete next[requestChatId];
            return next;
          });
        }
      }
    },
    [activeChat, inputText, scrollToEnd, token, userId]
  );

  const handleConfirmDeleteChat = useCallback(
    (chat: AiChatConversation) => {
      Alert.alert(
        'Delete Chat?',
        `Delete "${chat.title}" from this device? This cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              deletedChatIdsRef.current.add(chat.id);
              const remaining = await aiChatStorage.deleteConversation(userId, chat.id);
              if (mountedRef.current && activeUserIdRef.current === userId) {
                setConversations(remaining);
                setErrorByChatId((prev) => {
                  if (!prev[chat.id]) return prev;
                  const next = { ...prev };
                  delete next[chat.id];
                  return next;
                });
                if (activeChatIdRef.current === chat.id) {
                  const fresh = createConversation();
                  activeChatIdRef.current = fresh.id;
                  setActiveChat(fresh);
                }
              }
            },
          },
        ]
      );
    },
    [userId]
  );

  const handleConfirmClearAll = useCallback(() => {
    Alert.alert(
      'Clear All Chat History?',
      'This will remove every saved AI Fitness Coach conversation stored on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            for (const c of conversations) {
              deletedChatIdsRef.current.add(c.id);
            }
            deletedChatIdsRef.current.add(activeChatIdRef.current);
            await aiChatStorage.clearAllConversations(userId);
            if (mountedRef.current && activeUserIdRef.current === userId) {
              const fresh = createConversation();
              activeChatIdRef.current = fresh.id;
              setConversations([]);
              setActiveChat(fresh);
              setErrorByChatId({});
            }
          },
        },
      ]
    );
  }, [conversations, userId]);

  const handleOpenRename = useCallback((chat: AiChatConversation) => {
    setRenameTarget(chat);
    setRenameDraft(chat.title);
  }, []);

  const handleSaveRename = useCallback(async () => {
    if (!renameTarget) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    const targetId = renameTarget.id;
    const updated = await aiChatStorage.renameConversation(userId, targetId, trimmed);
    if (mountedRef.current && activeUserIdRef.current === userId) {
      setConversations(updated);
      if (activeChatIdRef.current === targetId) {
        setActiveChat((prev) => (prev.id === targetId ? { ...prev, title: trimmed } : prev));
      }
      setRenameTarget(null);
      setRenameDraft('');
    }
  }, [renameDraft, renameTarget, userId]);

  const renderMessage = ({ item }: { item: AiChatMessage }) => {
    const isUser = item.role === 'user';
    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.aiRow]}>
        {!isUser && (
          <View style={styles.aiAvatar}>
            <Ionicons name="sparkles" size={14} color="#0284C7" />
          </View>
        )}
        <View style={[styles.bubbleWrap, isUser && styles.userBubbleWrap]}>
          <View style={[styles.bubble, isUser ? styles.userBubble : styles.aiBubble]}>
            {isUser ? (
              <Text style={styles.userText}>{item.text}</Text>
            ) : (
              <AiMarkdownText content={item.text} />
            )}
          </View>
          <Text style={[styles.timestamp, isUser && styles.timestampRight]}>
            {formatTimeShort(item.timestamp)}
          </Text>
        </View>
      </View>
    );
  };

  const hasMessages = activeChat.messages.length > 0;
  const remainingChars = MAX_MESSAGE_LENGTH - inputText.length;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      {/* Clean White Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.headerIconBtn}
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color="#0F172A" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              AI Fitness Coach
            </Text>
            <View style={styles.geminiChip}>
              <Ionicons name="sparkles" size={10} color="#0284C7" />
              <Text style={styles.geminiChipText}>Gemini</Text>
            </View>
          </View>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {hasMessages ? activeChat.title : 'RunWars Personal Running Coach'}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => setHistoryVisible(true)}
            style={styles.headerIconBtn}
            accessibilityLabel="Previous chats"
          >
            <Ionicons name="time-outline" size={21} color="#0F172A" />
            {conversations.length > 0 && <View style={styles.historyDot} />}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleNewChat}
            style={[styles.headerIconBtn, styles.newChatBtn]}
            accessibilityLabel="Start new chat"
          >
            <Ionicons name="create-outline" size={19} color="#0284C7" />
          </TouchableOpacity>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 4 : 0}
      >
        {loadingStorage ? (
          <View style={styles.loadingState}>
            <ActivityIndicator size="large" color="#0284C7" />
            <Text style={styles.loadingText}>Loading local conversations…</Text>
          </View>
        ) : !hasMessages ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.welcomeContainer}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.welcomeCard}>
              <View style={styles.welcomeIconCircle}>
                <Ionicons name="sparkles" size={28} color="#0284C7" />
              </View>
              <Text style={styles.welcomeHeading}>Hey {firstName}, ready to train?</Text>
              <Text style={styles.welcomeBody}>
                I am your RunWars AI Fitness Coach. Ask me about stamina, pacing, workouts, nutrition, recovery, or your recent running progress.
              </Text>
              <View style={styles.localNotePill}>
                <Ionicons name="phone-portrait-outline" size={13} color="#475569" />
                <Text style={styles.localNoteText}>
                  Private & stored on this device only. Uninstalling or clearing app data may remove chat history.
                </Text>
              </View>
            </View>

            <Text style={styles.promptsHeading}>Suggested Questions</Text>
            <View style={styles.promptsList}>
              {SUGGESTED_PROMPTS.map((prompt) => (
                <TouchableOpacity
                  key={prompt}
                  style={styles.promptChip}
                  activeOpacity={0.78}
                  disabled={isSending}
                  onPress={() => handleSend(prompt)}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={16} color="#0284C7" />
                  <Text style={styles.promptChipText}>{prompt}</Text>
                  <Ionicons name="arrow-up-circle-outline" size={18} color="#94A3B8" />
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.medicalDisclaimer}>
              General fitness guidance only — not medical advice. Consult a qualified professional for pain, injury, or concerning symptoms.
            </Text>
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            data={activeChat.messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.messagesList}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => {
              if (isSending) {
                listRef.current?.scrollToEnd({ animated: true });
              }
            }}
            ListFooterComponent={
              <>
                {isSending && <TypingIndicator />}
                {errorMsg && (
                  <View style={styles.errorBanner}>
                    <Ionicons name="alert-circle-outline" size={18} color="#DC2626" />
                    <Text style={styles.errorText}>{errorMsg}</Text>
                    {lastFailedPrompt && !isSending && (
                      <TouchableOpacity
                        style={styles.retryBtn}
                        onPress={() => handleSend(lastFailedPrompt, true)}
                      >
                        <Text style={styles.retryText}>Retry</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </>
            }
          />
        )}

        {/* Error shown on empty welcome state too */}
        {!hasMessages && errorMsg && (
          <View style={styles.welcomeErrorWrap}>
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={18} color="#DC2626" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          </View>
        )}

        {/* Bottom Composer */}
        <View style={styles.composerOuter}>
          {inputText.length >= MAX_MESSAGE_LENGTH - 150 && (
            <Text
              style={[
                styles.charCounter,
                remainingChars < 0 && styles.charCounterOver,
              ]}
            >
              {remainingChars} characters left
            </Text>
          )}
          <View style={styles.composerRow}>
            <TextInput
              style={styles.input}
              placeholder="Ask your running coach..."
              placeholderTextColor="#94A3B8"
              value={inputText}
              onChangeText={setInputText}
              multiline
              maxLength={MAX_MESSAGE_LENGTH}
              editable={!isSending}
              textAlignVertical="center"
            />
            <TouchableOpacity
              style={[
                styles.sendBtn,
                (!inputText.trim() || isSending) && styles.sendBtnDisabled,
              ]}
              onPress={() => handleSend()}
              disabled={!inputText.trim() || isSending}
              accessibilityLabel="Send message"
            >
              {isSending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="send" size={18} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Previous Chats / History Modal */}
      <Modal
        visible={historyVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setHistoryVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.historySheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>Previous Chats</Text>
                <Text style={styles.sheetSubtitle}>
                  {conversations.length} saved locally on this device
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setHistoryVisible(false)}
                style={styles.headerIconBtn}
              >
                <Ionicons name="close" size={22} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <View style={styles.storageDisclaimerBox}>
              <Ionicons name="information-circle-outline" size={16} color="#0369A1" />
              <Text style={styles.storageDisclaimerText}>
                Chats are never stored in the RunWars cloud database. Uninstalling the app or clearing app data may delete your local history.
              </Text>
            </View>

            <TouchableOpacity
              style={styles.sheetNewChatBtn}
              onPress={handleNewChat}
              activeOpacity={0.82}
            >
              <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
              <Text style={styles.sheetNewChatText}>New Chat</Text>
            </TouchableOpacity>

            {conversations.length === 0 ? (
              <View style={styles.emptyHistory}>
                <Ionicons name="chatbubbles-outline" size={34} color="#CBD5E1" />
                <Text style={styles.emptyHistoryTitle}>No saved chats yet</Text>
                <Text style={styles.emptyHistorySub}>
                  Start a conversation and it will automatically be saved on your phone.
                </Text>
              </View>
            ) : (
              <FlatList
                data={conversations}
                keyExtractor={(item) => item.id}
                style={styles.historyList}
                contentContainerStyle={styles.historyListContent}
                renderItem={({ item }) => {
                  const isActive = item.id === activeChat.id;
                  return (
                    <TouchableOpacity
                      style={[styles.historyRow, isActive && styles.historyRowActive]}
                      activeOpacity={0.78}
                      onPress={() => handleSelectConversation(item)}
                    >
                      <View style={styles.historyIconWrap}>
                        <Ionicons
                          name={isActive ? 'chatbubble' : 'chatbubble-outline'}
                          size={16}
                          color={isActive ? '#0284C7' : '#64748B'}
                        />
                      </View>
                      <View style={styles.historyInfo}>
                        <Text style={styles.historyTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={styles.historyMeta} numberOfLines={1}>
                          {item.messages.length} msgs · {formatConversationDate(item.updatedAt)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.rowActionBtn}
                        onPress={() => handleOpenRename(item)}
                        accessibilityLabel="Rename chat"
                      >
                        <Ionicons name="pencil-outline" size={16} color="#475569" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.rowActionBtn}
                        onPress={() => handleConfirmDeleteChat(item)}
                        accessibilityLabel="Delete chat"
                      >
                        <Ionicons name="trash-outline" size={16} color="#DC2626" />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                }}
              />
            )}

            {conversations.length > 0 && (
              <TouchableOpacity
                style={styles.clearAllBtn}
                onPress={handleConfirmClearAll}
                activeOpacity={0.8}
              >
                <Ionicons name="trash-bin-outline" size={16} color="#DC2626" />
                <Text style={styles.clearAllText}>Clear All Chat History</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      {/* Rename Chat Modal */}
      <Modal
        visible={Boolean(renameTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setRenameTarget(null)}
      >
        <KeyboardAvoidingView
          style={styles.renameBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.renameCard}>
            <Text style={styles.renameTitle}>Rename Chat</Text>
            <TextInput
              style={styles.renameInput}
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder="Enter chat title"
              placeholderTextColor="#94A3B8"
              maxLength={48}
              autoFocus
            />
            <View style={styles.renameActions}>
              <TouchableOpacity
                style={styles.renameCancelBtn}
                onPress={() => setRenameTarget(null)}
              >
                <Text style={styles.renameCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.renameSaveBtn,
                  !renameDraft.trim() && styles.sendBtnDisabled,
                ]}
                onPress={handleSaveRename}
                disabled={!renameDraft.trim()}
              >
                <Text style={styles.renameSaveText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    position: 'relative',
  },
  newChatBtn: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
  },
  historyDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#0284C7',
  },
  headerCenter: {
    flex: 1,
    paddingHorizontal: 2,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  geminiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  geminiChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0284C7',
  },
  headerSubtitle: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13.5,
    color: '#64748B',
  },
  welcomeContainer: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 24,
  },
  welcomeCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
    alignItems: 'center',
    marginBottom: 22,
  },
  welcomeIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  welcomeHeading: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
  },
  welcomeBody: {
    fontSize: 13.5,
    lineHeight: 20,
    color: '#475569',
    textAlign: 'center',
    marginBottom: 14,
  },
  localNotePill: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 8,
    width: '100%',
  },
  localNoteText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#475569',
  },
  promptsHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 10,
    letterSpacing: 0.2,
  },
  promptsList: {
    gap: 9,
  },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  promptChipText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  medicalDisclaimer: {
    marginTop: 18,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#94A3B8',
    textAlign: 'center',
  },
  messagesList: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 18,
    gap: 10,
  },
  messageRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  userRow: {
    justifyContent: 'flex-end',
  },
  aiRow: {
    justifyContent: 'flex-start',
  },
  aiAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  bubbleWrap: {
    maxWidth: '82%',
  },
  userBubbleWrap: {
    alignItems: 'flex-end',
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  userBubble: {
    backgroundColor: '#0284C7',
    borderBottomRightRadius: 4,
  },
  aiBubble: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderBottomLeftRadius: 4,
  },
  userText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    lineHeight: 20,
  },
  timestamp: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 3,
    marginLeft: 4,
  },
  timestampRight: {
    marginRight: 4,
    marginLeft: 0,
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 12,
  },
  typingDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#0284C7',
  },
  typingLabel: {
    marginLeft: 4,
    fontSize: 12.5,
    color: '#475569',
    fontWeight: '500',
  },
  welcomeErrorWrap: {
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: '#991B1B',
  },
  retryBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  retryText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  composerOuter: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  charCounter: {
    fontSize: 11,
    color: '#64748B',
    textAlign: 'right',
    marginBottom: 4,
  },
  charCounterOver: {
    color: '#DC2626',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 22,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  input: {
    flex: 1,
    maxHeight: 110,
    minHeight: 34,
    fontSize: 14.5,
    color: '#0F172A',
    paddingTop: 4,
    paddingBottom: 4,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#0284C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  historySheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '82%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  sheetSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  storageDisclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  storageDisclaimerText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#0C4A6E',
  },
  sheetNewChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#0284C7',
    borderRadius: 12,
    paddingVertical: 11,
    marginBottom: 12,
  },
  sheetNewChatText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  emptyHistory: {
    alignItems: 'center',
    paddingVertical: 34,
    gap: 8,
  },
  emptyHistoryTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
  },
  emptyHistorySub: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    paddingHorizontal: 18,
  },
  historyList: {
    maxHeight: 330,
  },
  historyListContent: {
    gap: 8,
    paddingBottom: 6,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  historyRowActive: {
    backgroundColor: '#F0F9FF',
    borderColor: '#7DD3FC',
  },
  historyIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyInfo: {
    flex: 1,
  },
  historyTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  historyMeta: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
  },
  rowActionBtn: {
    padding: 6,
  },
  clearAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  clearAllText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '700',
  },
  renameBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  renameCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    gap: 12,
  },
  renameTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  renameInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    color: '#0F172A',
  },
  renameActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  renameCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  renameCancelText: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 13,
  },
  renameSaveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#0284C7',
  },
  renameSaveText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
