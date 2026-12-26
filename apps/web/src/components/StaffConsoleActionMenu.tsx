import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  Activity,
  ChevronDown,
  ClipboardList,
  Coins,
  Crown,
  Database,
  Flag,
  Globe2,
  MessageSquareWarning,
  Pencil,
  Settings,
  ShieldAlert,
  Trash2,
  Users,
  VolumeX,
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
    setOpen(deltaY > 0);
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  }

  function selectAction(tab: StaffTab) {
    setOpen(false);
    onSelect(tab);
  }

  return (
    <div
      ref={rootRef}
      className={`staff-header-action-sheet${open ? ' is-open' : ''}`}
    >
      <button
        type="button"
        className="staff-header-action-handle"
        aria-label={open ? 'Close staff actions' : 'Open staff actions'}
        aria-expanded={open}
        aria-controls="staff-header-action-list"
        onClick={() => {
          if (suppressClickRef.current) return;
          setOpen((current) => !current);
        }}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragStartYRef.current = null;
        }}
      >
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <nav
        id="staff-header-action-list"
        className="staff-header-action-list"
        aria-label="Staff control center actions"
        aria-hidden={!open}
      >
        {actions
          .filter((action) => action.show)
          .map((action) => (
            <button
              key={action.id}
              type="button"
              className={`staff-header-action-item${selectedTab === action.id ? ' active' : ''}${action.wide ? ' is-wide' : ''}`}
              aria-current={selectedTab === action.id ? 'page' : undefined}
              tabIndex={open ? 0 : -1}
              onClick={() => selectAction(action.id)}
            >
              <span className="staff-header-action-icon" aria-hidden="true">
                {action.icon}
              </span>
              <span>{action.label}</span>
              {action.id === 'applications' && showApplicationsUnreadDot && (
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
  );
}
