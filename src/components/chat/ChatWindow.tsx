"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  Send,
  Radio,
  ShieldAlert,
  UserX,
  LogOut,
  MoreVertical,
  RotateCcw,
  Reply,
  X,
  User,
} from "lucide-react";
import { MessageBubble } from "./MessageBubble";
import { ConfirmButton } from "./ConfirmButton";
import type { ChatMessage, PartnerInfo } from "@/hooks/useChatSocket";
import type { MessageReplyInfo } from "@/lib/protocol";
import { formatDistance } from "@/lib/distance";

interface ChatWindowProps {
  partner: PartnerInfo | null;
  messages: ChatMessage[];
  currentUserId?: string;
  currentUserDisplayName?: string;
  partnerLeaveReason?: "skip" | "leave" | "disconnect" | "inactivity" | null;
  isPartnerTyping?: boolean;
  isReconnecting?: boolean;
  isPartnerAway?: boolean;
  partnerDisconnectSeconds?: number | null;
  inactivityWarningSeconds?: number | null;
  onTypingChange?: (isTyping: boolean) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onSendMessage: (text: string, replyTo?: MessageReplyInfo) => void;
  onSkip: () => void;
  onLeave: () => void;
  onOpenReport: () => void;
  onOpenBlock: () => void;
}

export function ChatWindow({
  partner,
  messages,
  currentUserId,
  currentUserDisplayName,
  partnerLeaveReason,
  isPartnerTyping = false,
  isReconnecting = false,
  isPartnerAway = false,
  partnerDisconnectSeconds = null,
  inactivityWarningSeconds = null,
  onTypingChange,
  onToggleReaction,
  onSendMessage,
  onSkip,
  onLeave,
  onOpenReport,
  onOpenBlock,
}: ChatWindowProps) {
  const [inputText, setInputText] = useState("");
  const [matchSeconds, setMatchSeconds] = useState(0);
  const [showSafetyMenu, setShowSafetyMenu] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isNearBottomRef = useRef(true);
  const lastContainerHeightRef = useRef<number | null>(null);

  // Live match elapsed timer
  useEffect(() => {
    setMatchSeconds(0);
    const timer = setInterval(() => {
      setMatchSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [partner?.userId]);

  // Clear active reply when partner leaves or skips
  useEffect(() => {
    if (partnerLeaveReason) {
      setReplyingTo(null);
    }
  }, [partnerLeaveReason]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (behavior === "auto") {
      el.scrollTop = el.scrollHeight;
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 80;
  }, []);

  useEffect(() => {
    scrollToBottom("smooth");
  }, [messages, isPartnerTyping, scrollToBottom]);

  // Keep latest message visible when mobile virtual keyboard opens / shrinks viewport
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    lastContainerHeightRef.current = el.clientHeight;

    const pinOnShrink = () => {
      if (!scrollContainerRef.current) return;
      if (isNearBottomRef.current || document.activeElement === inputRef.current) {
        scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            const nextHeight = entry.contentRect.height;
            const prevHeight = lastContainerHeightRef.current;
            lastContainerHeightRef.current = nextHeight;
            if (prevHeight !== null && nextHeight < prevHeight) {
              requestAnimationFrame(pinOnShrink);
            }
          })
        : null;

    resizeObserver?.observe(el);

    const vv = window.visualViewport;
    const handleViewportResize = () => {
      requestAnimationFrame(pinOnShrink);
    };
    vv?.addEventListener("resize", handleViewportResize);

    return () => {
      resizeObserver?.disconnect();
      vv?.removeEventListener("resize", handleViewportResize);
    };
  }, []);

  const handleReply = useCallback((message: ChatMessage) => {
    setReplyingTo(message);
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const handleScrollToMessage = useCallback((messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-signal", "bg-signal/10");
      setTimeout(() => {
        el.classList.remove("ring-2", "ring-signal", "bg-signal/10");
      }, 1200);
    }
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setInputText(text);
    if (onTypingChange && !partnerLeaveReason) {
      onTypingChange(text.length > 0);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || partnerLeaveReason) return;
    if (onTypingChange) onTypingChange(false);

    const replyPayload: MessageReplyInfo | undefined = replyingTo
      ? {
          id: replyingTo.id,
          senderId: replyingTo.senderId,
          senderName: replyingTo.isSelf
            ? currentUserDisplayName || "You"
            : partner?.displayName || "Partner",
          text: replyingTo.text,
        }
      : undefined;

    onSendMessage(inputText, replyPayload);
    setInputText("");
    setReplyingTo(null);
    isNearBottomRef.current = true;

    // Keep mobile virtual keyboard open across consecutive messages
    inputRef.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      scrollToBottom("auto");
    });
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && replyingTo) {
      e.preventDefault();
      e.stopPropagation();
      setReplyingTo(null);
      return;
    }

    if (e.key === "Enter" && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)) {
      e.preventDefault();
    }
  };

  const isPartnerLeft = Boolean(partnerLeaveReason);

  const mins = Math.floor(matchSeconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = (matchSeconds % 60).toString().padStart(2, "0");

  return (
    <div className="flex flex-col h-full w-full rounded-none border-x-0 border-b-0 lg:rounded-2xl lg:border surface-card overflow-hidden animate-fade-in">
      {/* Top Chat Header */}
      <div className="shrink-0 px-3 sm:px-5 py-2 sm:py-3 bg-surface border-b border-line flex items-center justify-between gap-2">
        {/* Left: Avatar Icon + Partner Name + Online Status */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-full bg-signal/10 border border-signal/20 flex items-center justify-center text-signal shrink-0">
            <User className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm sm:text-base font-bold text-paper truncate leading-tight">
              {partner?.displayName || "Anonymous"}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-ash leading-tight mt-0.5 whitespace-nowrap overflow-hidden">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isPartnerLeft || isReconnecting || partnerDisconnectSeconds !== null
                    ? "bg-alert"
                    : isPartnerAway
                    ? "bg-amber-400"
                    : "bg-signal"
                } ${
                  isReconnecting ||
                  (partnerDisconnectSeconds !== null && !isPartnerLeft) ||
                  (isPartnerAway && !isPartnerLeft)
                    ? "animate-pulse"
                    : ""
                }`}
              />
              <span>
                {isPartnerLeft
                  ? "Disconnected"
                  : isReconnecting
                  ? "Reconnecting..."
                  : partnerDisconnectSeconds !== null
                  ? `Disconnecting · ${partnerDisconnectSeconds}s`
                  : isPartnerAway
                  ? "Away · In background"
                  : "Online"}
              </span>
              <span className="lg:hidden text-ash/75 truncate">
                · {formatDistance(partner?.distanceMeters, partner?.hasPreciseDistance)}
              </span>
            </div>
          </div>
        </div>

        {/* Right: End Chat + Overflow Menu (for mobile actions & desktop block/report shortcut) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <ConfirmButton
            label="End Chat"
            confirmLabel="Confirm"
            icon={<LogOut className="w-3.5 h-3.5 shrink-0" />}
            confirmIcon={<LogOut className="w-3.5 h-3.5 shrink-0 animate-pulse" />}
            onAction={onLeave}
            variant="leave"
            styleVariant="outline"
            size="compact"
            className="rounded-xl px-3 py-1.5"
            title="End chat and return to home"
            confirmTitle="Click again to end chat"
          />

          <div className="relative shrink-0 lg:hidden">
            <button
              type="button"
              onClick={() => setShowSafetyMenu(!showSafetyMenu)}
              aria-label="Match and safety options"
              className="p-2 rounded-xl bg-surface hover:bg-surface-raised border border-line text-ash hover:text-paper transition-colors"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showSafetyMenu && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setShowSafetyMenu(false)}
                />
                <div className="absolute right-0 top-full mt-1.5 w-48 rounded-2xl surface-card p-1.5 z-40 animate-fade-in">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSafetyMenu(false);
                      onSkip();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs font-medium text-paper hover:bg-surface-raised transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-signal" />
                    <span>Find Another</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSafetyMenu(false);
                      onOpenReport();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs font-medium text-alert hover:bg-alert/10 transition-colors"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-alert" />
                    <span>Report Peer...</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSafetyMenu(false);
                      onOpenBlock();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs font-medium text-alert hover:bg-alert/10 transition-colors"
                  >
                    <UserX className="w-3.5 h-3.5 text-alert" />
                    <span>Block Peer</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Partner Disconnect Grace Countdown Banner */}
      {partnerDisconnectSeconds !== null && !isPartnerLeft && (
        <div className="px-4 py-2 bg-alert/10 border-b border-alert/25 flex items-center justify-between gap-2 text-xs font-mono text-alert animate-fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-alert animate-pulse shrink-0" />
            <span className="truncate">
              Partner disconnected · Waiting {partnerDisconnectSeconds}s before ending chat
            </span>
          </div>
          <span className="tabular-nums font-semibold shrink-0">{partnerDisconnectSeconds}s</span>
        </div>
      )}

      {/* Inactivity Timeout Countdown Banner */}
      {inactivityWarningSeconds !== null && inactivityWarningSeconds > 0 && !isPartnerLeft && (
        <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/25 flex items-center gap-2 text-xs font-mono text-amber-700 dark:text-amber-300 animate-fade-in">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400 animate-pulse shrink-0" />
          <span className="truncate">
            Inactive chat · Closing in {inactivityWarningSeconds}s unless someone replies
          </span>
        </div>
      )}

      {/* Partner Left / Disconnected Notification Banner */}
      {isPartnerLeft && (
        <div className="px-4 py-2.5 bg-alert/10 border-b border-alert/20 flex items-center justify-between gap-2 animate-fade-in">
          <div className="flex items-center gap-2 text-xs font-mono text-alert">
            <span className="w-1.5 h-1.5 rounded-full bg-alert inline-block shrink-0" />
            <span>
              {partnerLeaveReason === "leave"
                ? "Signal lost: Partner left session"
                : partnerLeaveReason === "disconnect"
                ? "Signal lost: Partner disconnected"
                : partnerLeaveReason === "inactivity"
                ? "Session ended due to inactivity"
                : "Partner skipped connection"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onLeave}
              className="px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-raised border border-line text-ash hover:text-paper font-display text-xs transition-colors"
            >
              Exit
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="px-3 py-1 rounded-lg bg-signal text-on-signal font-display font-semibold text-xs hover:bg-signal/90 transition-colors"
            >
              Find Next
            </button>
          </div>
        </div>
      )}

      {/* Message Stream */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 w-full p-2.5 sm:p-5 overflow-y-auto overflow-x-hidden flex flex-col touch-pan-y"
      >
        {/* Thin inline Match Found banner on mobile — scrolls up naturally as messages pile up */}
        <div className="lg:hidden mb-2 shrink-0 rounded-xl bg-signal/10 border border-signal/20 px-3 py-1 flex items-center justify-center gap-1.5 text-center">
          <span aria-hidden="true" className="text-xs">🎉</span>
          <span className="font-display text-xs font-semibold text-paper">
            Match Found!
          </span>
        </div>

        {messages.length === 0 ? (
          <div className="flex-1 min-h-[120px] flex flex-col items-center justify-center text-center p-3 text-ash text-xs">
            <div className="w-9 h-9 rounded-full bg-signal/10 border border-signal/20 flex items-center justify-center text-signal mb-2">
              <Radio className="w-4.5 h-4.5 animate-pulse" />
            </div>
            <p className="font-display font-semibold text-sm text-paper">
              Say hello to {partner?.displayName || "your match"}
            </p>
            <p className="text-xs text-ash/85 mt-1 max-w-xs">
              Ephemeral 1-to-1 conversation. Messages are wiped immediately when you disconnect.
            </p>
          </div>
        ) : (
          <div className="space-y-1 sm:space-y-2">
            {messages.map((msg) => (
              <MessageBubble
                key={msg.clientMsgId || msg.id}
                message={msg}
                currentUserId={currentUserId}
                partnerDisplayName={partner?.displayName}
                onToggleReaction={onToggleReaction}
                onReply={handleReply}
                onScrollToMessage={handleScrollToMessage}
              />
            ))}
          </div>
        )}

        {/* Live Partner Typing Indicator Bubble */}
        {isPartnerTyping && (
          <div className="flex flex-col mb-2.5 items-start animate-slide-up w-full min-w-0">
            <div className="bg-bubble-partner border border-line rounded-2xl rounded-bl-sm px-3.5 py-2.5 shadow-xs flex items-center gap-1.5 max-w-[85%]">
              <span className="w-1.5 h-1.5 rounded-full bg-signal animate-bounce [animation-delay:-0.3s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-signal animate-bounce [animation-delay:-0.15s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-signal animate-bounce" />
            </div>
            <span className="font-mono text-[10px] text-ash/80 mt-1 px-1 tracking-tight truncate max-w-full">
              {partner?.displayName || "Partner"} is typing...
            </span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Active Replying To Banner */}
      {replyingTo && (
        <div className="px-3.5 sm:px-4 py-2 bg-surface-raised/90 border-t border-line flex items-center justify-between gap-2.5 animate-slide-up min-w-0 w-full overflow-hidden">
          <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
            <div className="w-1 self-stretch rounded-full bg-signal shrink-0" />
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-signal truncate">
                <Reply className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  Replying to{" "}
                  {replyingTo.isSelf ? "yourself" : partner?.displayName || "Partner"}
                </span>
              </div>
              <p className="text-ash text-xs font-body truncate">{replyingTo.text}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            className="p-1 rounded-lg text-ash hover:text-paper hover:bg-surface border border-transparent hover:border-line transition-colors shrink-0"
            aria-label="Cancel reply"
            title="Cancel reply [Esc]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Subtle Typing Status Bar above Composer */}
      {isPartnerTyping && !replyingTo && (
        <div className="px-4 py-1 bg-surface-raised/70 border-t border-line text-[11px] font-mono text-signal flex items-center gap-1.5 animate-fade-in min-w-0 w-full overflow-hidden">
          <span className="w-1.5 h-1.5 rounded-full bg-signal animate-pulse shrink-0" />
          <span className="truncate">{partner?.displayName || "Partner"} is typing...</span>
        </div>
      )}

      {/* Bottom Composer Bar (no + button) */}
      <div className="px-2.5 sm:px-4 py-2 sm:py-3 bg-surface border-t border-line flex items-center gap-2 min-w-0 w-full overflow-hidden">
        <form
          onSubmit={handleSend}
          className="flex-1 flex items-center gap-2 min-w-0 overflow-hidden"
        >
          <label htmlFor="chat-message-input" className="sr-only">
            Message
          </label>
          <input
            id="chat-message-input"
            name="chatMessage"
            autoComplete="off"
            enterKeyHint="send"
            ref={inputRef}
            type="text"
            value={inputText}
            disabled={isPartnerLeft}
            onChange={handleInputChange}
            onKeyDown={handleInputKeyDown}
            onFocus={() => {
              isNearBottomRef.current = true;
              scrollToBottom("auto");
              setTimeout(() => scrollToBottom("auto"), 120);
              setTimeout(() => scrollToBottom("auto"), 300);
            }}
            onInput={(e) => {
              const val = (e.target as HTMLInputElement).value;
              if (onTypingChange && !partnerLeaveReason) {
                onTypingChange(val.length > 0);
              }
            }}
            onBlur={() => onTypingChange?.(false)}
            placeholder={
              isPartnerLeft
                ? "Partner left. Click 'Find Another' or 'End Chat'..."
                : replyingTo
                ? `Replying to ${replyingTo.isSelf ? "yourself" : partner?.displayName || "Partner"}...`
                : "Type a message..."
            }
            maxLength={500}
            className="w-full min-w-0 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl bg-surface-raised border border-line focus:border-signal focus:outline-none text-base sm:text-sm text-paper placeholder-ash/60 transition-colors disabled:opacity-40"
          />
          <button
            type="submit"
            disabled={isPartnerLeft}
            aria-disabled={!inputText.trim() || isPartnerLeft}
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            className={`min-w-[44px] min-h-[40px] sm:min-h-[44px] px-3 sm:px-3.5 rounded-xl bg-signal text-on-signal transition-all shrink-0 font-medium shadow-xs flex items-center justify-center ${
              !inputText.trim() || isPartnerLeft
                ? "opacity-90 cursor-default"
                : "hover:bg-signal/90 active:scale-95"
            }`}
            title="Send message"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
