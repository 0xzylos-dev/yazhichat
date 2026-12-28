import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ClipboardList,
  Coins,
  Crown,
  Database,
  Flag,
  Globe2,
  MessageSquareWarning,
  Pencil,
  Shield,
  Settings,
  ShieldAlert,
  Trash2,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import type { SessionState } from '../types';

export type StaffTab =
  | 'reports'
  | 'rename'
  | 'chat'
  | 'restrictions'
  | 'users'
  | 'underage'
  | 'deletion-requests'
  | 'ip-activity'
  | 'rewards'
  | 'applications'
  | 'media'
  | 'settings'
  | 'security'
  | 'audit';

interface StaffAction {
  id: StaffTab;
  label: string;
  icon: React.ReactNode;
  show: boolean;
  wide?: boolean;
}

export function StaffConsoleActionMenu({
  session,
  selectedTab,
  showApplicationsUnreadDot,
  onSelect,
}: {
  session: SessionState;
  selectedTab: StaffTab;
  showApplicationsUnreadDot: boolean;
  onSelect: (tab: StaffTab) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const [triggerTarget, setTriggerTarget] = useState<HTMLElement | null>(null);
  const refreshTriggerTargetRef = useRef<() => void>(() => {});

  const isOwner = session.user.role === 'OWNER';
  const canEditIdentity = isOwner || session.user.role === 'ADMIN';
  const actions: StaffAction[] = [
    { id: 'reports', label: 'Reports', icon: <Flag />, show: true },
    {
      id: 'chat',
      label: 'Chat Moderation',
      icon: <MessageSquareWarning />,
      show: true,
    },
    {
      id: 'restrictions',
      label: 'Mutes & Restrictions',
      icon: <VolumeX />,
      show: true,
    },
    {
      id: 'users',
      label: session.permissions.includes('staff:manage_moderators')
        ? 'Users & Staff'
        : 'Active Users',
      icon: <Users />,
      show: true,
    },
    { id: 'rename', label: 'Rename', icon: <Pencil />, show: canEditIdentity },
    {
      id: 'underage',
      label: 'Underage Blocks',
      icon: <ShieldAlert />,
      show: isOwner,
    },
    {
      id: 'deletion-requests',
      label: 'Delete Requests',
      icon: <Trash2 />,
      show: isOwner,
    },
    {
      id: 'ip-activity',
      label: 'IP Activity',
      icon: <Globe2 />,
      show: isOwner,
    },
    {
      id: 'rewards',
      label: 'Rewards Config',
      icon: <Coins />,
      show: session.permissions.includes('rewards:configure'),
    },
    {
      id: 'media',
      label: 'Media / BGM Pool',
      icon: <Database />,
      show: session.permissions.includes('media:manage_pool'),
    },
    {
      id: 'settings',
      label: 'Site Settings',
      icon: <Settings />,
      show: session.permissions.includes('site:settings'),
    },
    {
      id: 'security',
      label: 'Security & Matrix',
      icon: <Crown />,
      show: session.permissions.includes('site:security'),
    },
    { id: 'audit', label: 'Audit Log', icon: <Activity />, show: true },
    {
      id: 'applications',
      label: 'Application Receiving Center',
      icon: <ClipboardList />,
      show: isOwner,
      wide: true,
    },
  ];

  useEffect(() => {
    let observedToolbar: HTMLElement | null = null;
    const resizeObserver = new ResizeObserver(() => {
      refreshTriggerTargetRef.current();
    });
    const refreshTriggerTarget = () => {
      const youtubeMarks = document.querySelectorAll<HTMLElement>(
        '.composer-youtube-mark',
      );
      let nextTarget: HTMLElement | null = null;
      let nextToolbar: HTMLElement | null = null;

      for (const mark of youtubeMarks) {
        const markRect = mark.getBoundingClientRect();
        if (markRect.width === 0 || markRect.height === 0) continue;

        const toolbar = mark.closest<HTMLElement>('.composer-toolbar');
        const tools = mark.closest<HTMLElement>('.composer-tools-left');
        if (!toolbar || !tools) continue;

        nextTarget = tools;
        nextToolbar = toolbar;
        break;
      }

      if (observedToolbar !== nextToolbar) {
        resizeObserver.disconnect();
        observedToolbar = nextToolbar;
        if (observedToolbar) resizeObserver.observe(observedToolbar);
      }
      setTriggerTarget((current) =>
        current === nextTarget ? current : nextTarget,
      );
    };
    refreshTriggerTargetRef.current = refreshTriggerTarget;
    const mutationObserver = new MutationObserver(() => {
      if (!observedToolbar?.isConnected) refreshTriggerTarget();
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
    window.addEventListener('resize', refreshTriggerTarget);
    refreshTriggerTarget();
    return () => {
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('resize', refreshTriggerTarget);
      refreshTriggerTargetRef.current = () => {};
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    dragStartYRef.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerUp(event: PointerEvent<HTMLButtonElement>) {
    const startY = dragStartYRef.current;
    dragStartYRef.current = null;
    if (startY === null) return;
    const deltaY = event.clientY - startY;
    if (Math.abs(deltaY) < 18) return;
    suppressClickRef.current = true;
    setOpen(deltaY < 0);
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  }

  function selectAction(tab: StaffTab) {
    setOpen(false);
    onSelect(tab);
  }

  return (
    <>
      {triggerTarget &&
        createPortal(
          <button
            type="button"
            className="tool-pill composer-icon-btn staff-composer-action-btn"
            aria-label="Open staff actions"
            aria-expanded={open}
            title="Staff actions"
            onClick={() => {
              if (!suppressClickRef.current) setOpen(true);
            }}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => {
              dragStartYRef.current = null;
            }}
          >
            <Shield size={16} aria-hidden="true" />
          </button>,
          triggerTarget,
        )}
      {open &&
        createPortal(
          <div
            className="sheet-backdrop member-action-backdrop staff-console-action-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Staff actions"
            onClick={() => setOpen(false)}
          >
            <div
              ref={rootRef}
              className="sheet-panel member-action-panel staff-console-action-panel"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="staff-action-sheet-grabber"
                aria-label="Close staff actions"
                onClick={() => {
                  if (!suppressClickRef.current) setOpen(false);
                }}
                onPointerDown={handlePointerDown}
                onPointerUp={handlePointerUp}
                onPointerCancel={() => {
                  dragStartYRef.current = null;
                }}
              >
                <span className="auth-sheet-handle" aria-hidden="true" />
              </button>
              <div className="auth-inline-heading">
                <h2 className="auth-inline-title">Staff Actions</h2>
                <button
                  type="button"
                  className="auth-sheet-close"
                  aria-label="Close staff actions"
                  onClick={() => setOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <nav
                id="staff-header-action-list"
                className="staff-header-action-list"
                aria-label="Staff control center actions"
              >
                {actions
                  .filter((action) => action.show)
                  .map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      className={`staff-header-action-item${selectedTab === action.id ? ' active' : ''}${action.wide ? ' is-wide' : ''}`}
                      aria-current={
                        selectedTab === action.id ? 'page' : undefined
                      }
                      onClick={() => selectAction(action.id)}
                    >
                      <span
                        className="staff-header-action-icon"
                        aria-hidden="true"
                      >
                        {action.icon}
                      </span>
                      <span>{action.label}</span>
                      {action.id === 'applications' &&
                        showApplicationsUnreadDot && (
                          <span
                            className="staff-action-unread-dot"
                            aria-label="Unseen staff applications"
                            title="Unseen staff applications"
                          />
                        )}
                    </button>
                  ))}
              </nav>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
