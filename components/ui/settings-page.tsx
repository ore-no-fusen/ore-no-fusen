/**
 * 設定画面 (Settings Page)
 *
 * 責務:
 * - アプリケーション全体の設定UI（全般、外観、データ、情報）の構築
 * - `useSettings` ストアとの連携による設定値の読み書き
 * - 言語切り替え、自動起動設定、インポート機能の実装
 */

"use client"

import TrashRetentionSettings from "@/app/components/TrashRetentionSettings"

import { publicGuideLinks } from '@/lib/public-links';

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react"
import MemberSettings from "@/app/components/MemberSettings"
import SupportMemberNumber from "@/app/components/SupportMemberNumber"
import AnnouncementCard, { announcementReplyDraft, type ReceivedAnnouncement } from "@/app/components/AnnouncementCard"
import AnnouncementDeliveryStatus from "@/app/components/AnnouncementDeliveryStatus"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { Monitor, Moon, Sun, Laptop, Save, FolderOpen, Info, Settings, Database, Type, Volume2, Globe, Reply, Smartphone, HelpCircle, MousePointer2, Keyboard, ShieldCheck, Sparkles, Pin, Search, AlertCircle, ChevronRight, Wrench, ExternalLink, HardDrive, Cloud, RefreshCw, Send, Inbox, Trash2, FileJson, Copy, X, Activity, ImageIcon, Video, FileText, Heart } from "lucide-react"

// ★さっき作った「倉庫番」をインポート
import { useSettings, type AppSettings } from "@/lib/settings-store"
// ★翻訳関数をインポート
import { getTranslation, type TranslationKey, type Language } from "@/lib/i18n"
import { formatShortcutLabel, hasShortcutConflict, keyboardEventToShortcut } from "@/app/utils/shortcutKey"
import { formatNewNoteTriggerLabel } from "@/app/utils/newNoteTriggerLabel"
import { getSettingsPageText } from "@/app/utils/settingsPageText"
import { trackDonationEvent } from "@/app/utils/analytics"
import { trackLocalUsage, trackLocalUsageOnce } from "@/app/utils/localUsageFeatures"
import { monthlyBackupToggleChanges } from "@/app/utils/monthlyBackupSettings"
import { playSoundPreview } from "@/app/utils/soundManager"
import { type SoundScene } from "@/app/utils/soundPreferences"
import { normalizeSettingsTheme, resolveSettingsTheme } from "@/app/utils/settingsTheme"
import { refreshImportedNotes, type ImportStats } from "@/app/utils/importRefresh"
import { getDistributionEdition } from "@/app/utils/storeMigration"
import { saveCrystalFormats } from "@/app/api/crystalFormats"
import {
    DEFAULT_CRYSTAL_FORMATS,
    loadCrystalFormats,
    normalizeCrystalFormats,
    type CrystalFormats,
    type CrystalSectionConfig,
    type CrystalType,
    type CrystalTypeFormat,
} from "@/app/utils/crystalFormatConfig"
import {
    CRYSTAL_TYPE_LABELS,
    ROLE_LABELS,
    addFreeSection,
    addNamedFreeSection,
    cloneCrystalFormats,
    localizeDefaultCrystalFormatsIfUntouched,
    moveFreeSection,
    removeFreeSection,
    resetCrystalTypeFormat,
} from "@/app/utils/crystalFormatEditor"
import {
    ackFeedbackConversationMessages,
    loadFeedbackConversationImage,
    getFeedbackAppVersion,
    linkFeedbackMember,
    markFeedbackConversationActive,
    clearFeedbackConversationIdentity,
    deleteFeedbackUploadedAttachment,
    deleteFeedbackConversation,
    resolveFeedbackApiBaseUrl,
    getFeedbackConversationIdentity,
    getOrCreateFeedbackConversationIdentity,
    getUnreadDeveloperReplyIds,
    hasUnreadDeveloperReply,
    pollFeedbackConversationMessages,
    checkFeedbackConversationMessages,
    saveFeedbackConversationIdentity,
    setFeedbackConversationUnreadState,
    setFeedbackConversationBoardOpen,
    uploadFeedbackAttachment,
} from "@/app/utils/feedbackConversation"
import { assertFeedbackImages } from "@/app/utils/feedbackImage"
import { buildConversationTimeline, parseAnnouncementReply } from "@/app/utils/developerConversationTimeline"
import { DISCORD_AUTO_INGEST_STORAGE_KEY, DISCORD_INGEST_SECRET_STORAGE_KEY, DISCORD_INGEST_TARGET_STORAGE_KEY, getDiscordIngestApiBaseUrl, getDiscordIngestTarget, type DiscordIngestTarget } from "@/app/utils/discordReplyIngest"

import { Button } from "@/components/ui/button"
import WebSendSettings from "./web-send-settings"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"

const SettingsLanguageContext = React.createContext<Language>('ja')

// [NEW] Props定義
type SettingsPageProps = {
    onClose?: () => void;
    defaultTab?: string;
    iphoneDriveDisconnected?: boolean;
    /** 保存先フォルダが消えていて再セットアップ中の通知を出すか */
    baseFolderMissing?: boolean;
    /** 失われた保存先フォルダのパス（バナー表示用） */
    missingFolderPath?: string | null;
}

const PRODUCTION_SUPPORT_PAGE_URL = 'https://ore-no-fusen.vercel.app/endroll';
const DEVELOP_SUPPORT_PAGE_URL = 'https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/endroll';

function getSupportPageUrl(language: Language): string {
    const baseUrl = process.env.NODE_ENV === 'development'
        ? DEVELOP_SUPPORT_PAGE_URL
        : PRODUCTION_SUPPORT_PAGE_URL;
    return language === 'en' ? `${baseUrl}?lang=en` : baseUrl;
}

function getStoredDiscordIngestSecret(): string {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(DISCORD_INGEST_SECRET_STORAGE_KEY) ?? '';
}

export default function SettingsPage({ onClose, defaultTab, iphoneDriveDisconnected, baseFolderMissing, missingFolderPath }: SettingsPageProps) {
    const normalizeSection = (section?: string) => section === "appearance" ? "general" : (section ?? "general")
    const [activeSection, setActiveSection] = useState(normalizeSection(defaultTab))

    useEffect(() => {
        if (defaultTab) setActiveSection(normalizeSection(defaultTab))
    }, [defaultTab])

    // ★ここで「倉庫番」を呼び出し！
    // loading: 読み込み中かどうか
    // settings: 現在の設定データ
    // saveSettings: 保存するための関数
    const { settings, saveSettings, loading } = useSettings()
    const [systemPrefersDark, setSystemPrefersDark] = useState(false)
    const selectedTheme = normalizeSettingsTheme(settings.settings_theme)
    const effectiveTheme = resolveSettingsTheme(selectedTheme, systemPrefersDark)

    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return
        const media = window.matchMedia('(prefers-color-scheme: dark)')
        const update = () => setSystemPrefersDark(media.matches)
        update()
        media.addEventListener('change', update)
        return () => media.removeEventListener('change', update)
    }, [])

    // ★翻訳関数を設定の言語から作成
    const t = useMemo(() => getTranslation((settings.language as Language) || 'ja'), [settings.language])
    const ui = useMemo(() => getSettingsPageText((settings.language as Language) || 'ja'), [settings.language])

    // インポート機能用State
    const [importSourcePath, setImportSourcePath] = useState("")
    const [isImporting, setIsImporting] = useState(false)

    // バックアップ機能用State
    const [backupDestPath, setBackupDestPath] = useState("")
    const [isBackingUp, setIsBackingUp] = useState(false)

    // 読み込み中は「読み込み中...」と出す（チラつき防止）
    if (loading) {
        return <div className="flex h-screen items-center justify-center bg-white">{t('common.loading')}</div>
    }

    // 設定を変更する共通の関数
    // key: 変えたい項目の名前（例: "autoStart"）
    // value: 新しい値
    const updateSetting = (key: keyof AppSettings, value: any) => {
        const newSettings = { ...settings, [key]: value }
        saveSettings(newSettings)
    }
    const updateSettings = (changes: Partial<AppSettings>) => {
        saveSettings({ ...settings, ...changes })
    }

    // コンテンツの切り替えロジック（データをプロップスとして渡す）
    const renderContent = () => {
        switch (activeSection) {
            case "general":
                return <GeneralSection settings={settings} onUpdate={updateSetting} t={t} />
            case "web-send":
                return <WebSendSettings english={settings.language === "en"} openDriveSettings={() => setActiveSection("iphone")} />
            case "hotkeys":
                return <HotkeySection settings={settings} saveSettings={saveSettings} ui={ui} />
            case "crystal-format":
                return <CrystalFormatSection language={settings.language} ui={ui} />
            case "data":
                return <DataSection
                    settings={settings}
                    onUpdate={updateSetting}
                    onUpdateMany={updateSettings}
                    t={t}
                    importSourcePath={importSourcePath}
                    setImportSourcePath={setImportSourcePath}
                    isImporting={isImporting}
                    setIsImporting={setIsImporting}
                    backupDestPath={backupDestPath}
                    setBackupDestPath={setBackupDestPath}
                    isBackingUp={isBackingUp}
                    setIsBackingUp={setIsBackingUp}
                />
            case "about":
                return <AboutSection t={t} language={settings.language} />
            case "iphone":
                return <IphoneSection settings={settings} onUpdate={updateSetting} t={t} iphoneDriveDisconnected={iphoneDriveDisconnected ?? false} />
            case "help":
                return <HelpSection
                    t={t}
                    language={settings.language}
                    launcherShortcutLabel={settings.disabled_hotkeys?.includes("quick_launcher") ? ui.hotkeys.disabled : formatShortcutLabel(settings.shortcut_quick_launcher || "ctrl+p")}
                    shortcutSettings={settings}
                    newNoteTriggerLabel={formatNewNoteTriggerLabel(settings.new_note_trigger, settings.shortcut_new_note, settings.language, !settings.disabled_hotkeys?.includes('new_note'))}
                />
            case "feedback":
                return <FeedbackSection t={t} language={settings.language} />
            case "conversation":
                return <><MemberSettings language={settings.language} /><DeveloperConversationSection language={settings.language} /></>
            case "advanced":
                return <AdvancedSection settings={settings} t={t} />
            default:
                return <GeneralSection settings={settings} onUpdate={updateSetting} t={t} />
        }
    }

    return (
        <SettingsLanguageContext.Provider value={settings.language}>
        <div className={`settings-theme-root ${effectiveTheme === 'dark' ? 'dark' : ''} flex h-screen w-full overflow-hidden bg-slate-50 text-foreground`} data-settings-theme={effectiveTheme}>
            <style>{`
                .settings-theme-root[data-settings-theme="dark"] { background: #101722 !important; color: #e8edf5; }
                .settings-theme-root[data-settings-theme="dark"] [class*="bg-white"] { background-color: #192230 !important; }
                .settings-theme-root[data-settings-theme="dark"] [class*="bg-slate-50"], .settings-theme-root[data-settings-theme="dark"] [class*="bg-gray-50"] { background-color: #101722 !important; }
                .settings-theme-root[data-settings-theme="dark"] [class*="border-slate-"], .settings-theme-root[data-settings-theme="dark"] [class*="border-gray-"] { border-color: #344154 !important; }
                .settings-theme-root[data-settings-theme="dark"] [class*="text-slate-9"], .settings-theme-root[data-settings-theme="dark"] [class*="text-gray-9"] { color: #edf1f6 !important; }
                .settings-theme-root[data-settings-theme="dark"] [class*="text-slate-"], .settings-theme-root[data-settings-theme="dark"] [class*="text-gray-"] { color: #c4ceda; }
                .settings-theme-root[data-settings-theme="dark"] [class*="hover:bg-slate-"]:hover, .settings-theme-root[data-settings-theme="dark"] [class*="hover:bg-gray-"]:hover { background-color: #273244 !important; }
                .settings-theme-root[data-settings-theme="dark"] input, .settings-theme-root[data-settings-theme="dark"] textarea, .settings-theme-root[data-settings-theme="dark"] select { background-color: #202b3b; color: #edf1f6; border-color: #435066; }
                .settings-theme-root[data-settings-theme="dark"] [data-settings-sidebar-active] { background-color: #303b4d !important; }
            `}</style>
            {/* サイドバー */}
            <aside className="w-60 shrink-0 overflow-y-auto border-r border-slate-200 bg-white px-4 py-5">
                <div className="mb-5 flex items-center gap-2 px-2 py-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                        <Settings className="h-5 w-5" />
                    </div>
                    <span className="text-lg font-bold tracking-tight">{t('settings.title')}</span>
                </div>
                <nav className="space-y-1">
                    <SidebarItem
                        icon={<Settings className="mr-3 h-4 w-4" />}
                        label={t('settings.general')}
                        isActive={activeSection === "general"}
                        onClick={() => setActiveSection("general")}
                    />
                    <SidebarItem
                        icon={<Database className="mr-3 h-4 w-4" />}
                        label={t('settings.data')}
                        isActive={activeSection === "data"}
                        onClick={() => setActiveSection("data")}
                    />
                    <SidebarItem
                        icon={<Smartphone className="mr-3 h-4 w-4" />}
                        label={t('settings.iphone')}
                        isActive={activeSection === "iphone"}
                        onClick={() => setActiveSection("iphone")}
                        badge={iphoneDriveDisconnected}
                    />
                    <SidebarItem
                        icon={<FileText className="mr-3 h-4 w-4" />}
                        label={settings.language === "en" ? "Send files from Web to PC" : "WebからPCにファイルを送る"}
                        isActive={activeSection === "web-send"}
                        onClick={() => setActiveSection("web-send")}
                    />
                    <SidebarItem
                        icon={<Keyboard className="mr-3 h-4 w-4" />}
                        label={ui.sidebar.hotkeys}
                        isActive={activeSection === "hotkeys"}
                        onClick={() => setActiveSection("hotkeys")}
                    />
                    <SidebarItem
                        icon={<FileText className="mr-3 h-4 w-4" />}
                        label={ui.sidebar.templates}
                        isActive={activeSection === "crystal-format"}
                        onClick={() => setActiveSection("crystal-format")}
                    />
                    <div className="pt-4 pb-2">
                        <Separator />
                        <span className="text-xs font-semibold text-muted-foreground px-4 py-2 block uppercase tracking-wider">Help & Support</span>
                    </div>
                    <SidebarItem
                        icon={<HelpCircle className="mr-3 h-4 w-4" />}
                        label={t('settings.help.menuTitle')}
                        isActive={activeSection === "help"}
                        onClick={() => setActiveSection("help")}
                    />
                    <SidebarItem
                        icon={<Info className="mr-3 h-4 w-4" />}
                        label={t('settings.about')}
                        isActive={activeSection === "about"}
                        onClick={() => setActiveSection("about")}
                    />
                    <SidebarItem
                        icon={<div className="mr-3 h-4 w-4">📨</div>}
                        label={t('settings.feedback.menuTitle')}
                        isActive={activeSection === "feedback"}
                        onClick={() => { setActiveSection("feedback"); trackLocalUsageOnce('feedback_hotline'); }}
                    />
                    <SidebarItem
                        icon={<Inbox className="mr-3 h-4 w-4" />}
                        label={ui.sidebar.conversation}
                        isActive={activeSection === "conversation"}
                        onClick={() => { setActiveSection("conversation"); trackLocalUsageOnce('developer_board'); }}
                    />
                    <SidebarItem
                        icon={<Heart className="mr-3 h-4 w-4" />}
                        label={t('settings.support.menuTitle')}
                        isActive={false}
                        onClick={async () => {
                            trackLocalUsageOnce('support_developer')
                            const url = getSupportPageUrl(settings.language)
                            trackDonationEvent('donation_cta_click', {
                                donation_source: 'desktop_settings_sidebar',
                            })
                            try {
                                const { open } = await import('@tauri-apps/plugin-shell')
                                await open(url)
                            } catch (e) {
                                console.error('Failed to open support page:', e)
                                window.open(url, '_blank')
                            }
                        }}
                    />

                    <div className="pt-4 pb-2">
                        <Separator />
                        <span className="text-xs font-bold text-muted-foreground px-4 py-2 block uppercase tracking-wider">{t('settings.advanced.section')}</span>
                    </div>
                    <SidebarItem
                        icon={<Wrench className="mr-3 h-4 w-4" />}
                        label={t('settings.advanced.menuTitle')}
                        isActive={activeSection === "advanced"}
                        onClick={() => setActiveSection("advanced")}
                    />
                </nav>
            </aside>

            {/* メインコンテンツエリア */}
            <main className="flex flex-1 flex-col overflow-hidden bg-slate-50" data-settings-content>
                <div className="flex-1 overflow-y-auto px-8 py-10">
                    <div className="mx-auto w-full max-w-5xl">
                    {baseFolderMissing && (
                        <div className="mb-8 rounded-lg border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 text-xl font-bold">!</div>
                            <div className="flex-1 text-sm leading-6 text-amber-900">
                                <p className="font-bold text-amber-900 mb-1">
                                    {settings.language === 'en' ? 'The save folder is currently unavailable.' : '保存先フォルダを現在利用できません。'}
                                </p>
                                {missingFolderPath && (
                                    <p className="text-xs text-amber-800 mb-2 font-mono break-all">
                                        {settings.language === 'en' ? 'Previous location' : '以前の場所'}: {missingFolderPath}
                                    </p>
                                )}
                                <p className="text-amber-800 mb-3">
                                    {settings.language === 'en'
                                        ? 'To protect your data, note access is paused and the previous location is unchanged. Reconnect the external or synced folder, or change the save location in Data Management.'
                                        : '安全のため付箋の読み書きを停止し、以前の保存場所は変更していません。外付けドライブや同期フォルダを再接続するか、「データ管理」から保存先を変更してください。'}
                                </p>
                                {activeSection !== 'data' && (
                                    <button
                                        type="button"
                                        onClick={() => setActiveSection('data')}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 transition-colors"
                                    >
                                        {settings.language === 'en' ? 'Open Data Management →' : 'データ管理タブを開く →'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                    {renderContent()}
                    </div>
                </div>

                {/* フッター - 設定完了ボタン */}
                <div className="border-t border-slate-200 bg-white px-8 py-4 flex justify-end gap-3">
                    <Button
                        variant="default"
                        size="lg"
                        className="min-w-[140px]"
                        onClick={async () => {
                            try {
                                // 設定を保存
                                await saveSettings(settings)

                                const { invoke } = await import("@tauri-apps/api/core")
                                const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow")

                                // setup_first_launch を呼び出してベースパスを設定
                                // ※ カスタムパスがある場合でも、ディレクトリ作成等のために必ず呼び出す必要がある
                                let basePath = settings.base_path
                                if (!basePath || basePath.trim() === "") {
                                    // デフォルトパスを使用してセットアップ
                                    basePath = await invoke<string>("setup_first_launch", {
                                        useDefault: true,
                                        customPath: null,
                                        importPath: null
                                    })
                                } else {
                                    // カスタムパスを使用してセットアップ
                                    basePath = await invoke<string>("setup_first_launch", {
                                        useDefault: false,
                                        customPath: basePath,
                                        importPath: isImporting ? importSourcePath : null
                                    })
                                }

                                // [Check] 既存のノートがあるか確認
                                const existingNotes = await invoke<any[]>("fusen_list_notes", { folderPath: basePath });

                                if (existingNotes.length === 0) {
                                    // ノートがない場合のみ、初期ノートを作成
                                    const newNote = await invoke<{
                                        meta: { path: string; x?: number; y?: number; width?: number; height?: number }
                                        frontmatter: string
                                    }>("fusen_create_note", {
                                        folderPath: basePath,
                                        context: settings.language === 'en' ? "Your first note (safe to delete)" : "はじめての付箋（消してOK）"
                                    })

                                    // 初期内容を設定
                                    const initialContent = settings.language === 'en'
                                        ? `Your first note (safe to delete)

Write right away
**Add emphasis**
It stays here!`
                                        : `はじめの付箋(消してOK)

すぐ書ける
**強調できる**
そこに残る！`

                                    await invoke("fusen_save_note", {
                                        path: newNote.meta.path,
                                        body: initialContent,
                                        frontmatterRaw: newNote.frontmatter || "",
                                        allowRename: false
                                    })

                                    // 付箋ウィンドウを開く
                                    const notePath = newNote.meta.path
                                    const safePath = notePath.replace(/\\/g, "/")
                                    const pathParam = encodeURIComponent(safePath)
                                    const url = `/?path=${pathParam}`

                                    // ウィンドウラベルを生成
                                    const normalizedPath = safePath.toLowerCase().replace(/\/+/g, "/").replace(/\/$/, "")
                                    let hash = 0
                                    for (let i = 0; i < normalizedPath.length; i++) {
                                        const char = normalizedPath.charCodeAt(i)
                                        hash = ((hash << 5) - hash) + char
                                        hash = hash & hash
                                    }
                                    const label = `note-${Math.abs(hash).toString(36)}`

                                    // 付箋ウィンドウを作成
                                    new WebviewWindow(label, {
                                        url,
                                        transparent: true,
                                        decorations: false,
                                        alwaysOnTop: false,
                                        visible: true,
                                        width: 400,
                                        height: 300,
                                        x: 100,
                                        y: 100,
                                        skipTaskbar: false,
                                        focus: true,
                                    })
                                }

                                // [Reload] 設定適用を確実にするため、アプリ全体をリロードしない
                                // window.location.reload();
                                onClose?.();

                            } catch (e) {
                                console.error("設定の保存に失敗:", e)
                                alert(settings.language === 'en'
                                    ? "Failed to save settings. Please try again."
                                    : "設定の保存に失敗しました: " + String(e))
                            }
                        }}
                    >
                        <Save className="mr-2 h-4 w-4" />
                        {t('settings.save')}
                    </Button>
                </div>
            </main>
        </div>
        </SettingsLanguageContext.Provider>
    )
}

// --- 以下、各セクションの部品 ---
// ※設定データを受け取れるように改造しました

function SidebarItem({
  icon, label, isActive, onClick, badge
}: {
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
  badge?: boolean;
}) {
    return (
        <Button
            variant={isActive ? "secondary" : "ghost"}
            className={`h-10 w-full justify-start rounded-lg px-3 ${isActive ? "bg-slate-100 font-semibold text-slate-950" : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"}`}
            data-settings-sidebar-active={isActive || undefined}
            onClick={onClick}
        >
            {icon}
            <span className="flex-1 text-left">{label}</span>
            {badge && (
                <span className="ml-auto h-2 w-2 rounded-full bg-red-500 flex-shrink-0" />
            )}
        </Button>
    )
}

// プロップスの型定義
type SectionProps = {
    settings: AppSettings
    onUpdate: (key: keyof AppSettings, value: any) => void
    t: (key: any) => string
}

// DataSection用の拡張Props
type DataSectionProps = SectionProps & {
    onUpdateMany: (changes: Partial<AppSettings>) => void;
    importSourcePath: string;
    setImportSourcePath: (path: string) => void;
    isImporting: boolean;
    setIsImporting: (val: boolean) => void;
    backupDestPath: string;
    setBackupDestPath: (path: string) => void;
    isBackingUp: boolean;
    setIsBackingUp: (val: boolean) => void;
}

type HotkeyAction = 'new_note' | 'toggle_visibility' | 'arrange' | 'quick_launcher';
type NewNoteTrigger = 'shortcut' | 'double_ctrl' | 'double_shift';
type HotkeyBindings = {
    disabled_hotkeys?: string[];
    new_note_trigger: NewNoteTrigger;
    new_note: string;
    toggle_visibility: string;
    arrange: string;
    quick_launcher: string;
}
type HotkeyCheckResult = {
    available: boolean;
    reason: 'ok' | 'self' | 'internal' | 'external' | 'reserved';
    conflict_action?: HotkeyAction | null;
}
type SettingsPageText = ReturnType<typeof getSettingsPageText>;

const HOTKEY_ACTION_LABELS: Record<AppSettings['language'], Record<HotkeyAction, string>> = {
    ja: {
        new_note: '新規付箋',
        toggle_visibility: '表示切替',
        arrange: '整列',
        quick_launcher: 'クイックランチャー',
    },
    en: {
        new_note: 'New note',
        toggle_visibility: 'Toggle visibility',
        arrange: 'Arrange',
        quick_launcher: 'Quick launcher',
    },
}

function HotkeySection({ settings, saveSettings, ui }: {
    settings: AppSettings;
    saveSettings: (settings: AppSettings) => Promise<void>;
    ui: SettingsPageText;
}) {
    const [bindings, setBindings] = useState<HotkeyBindings | null>(null)
    const [captureAction, setCaptureAction] = useState<HotkeyAction | null>(null)
    const [candidateShortcut, setCandidateShortcut] = useState<string | null>(null)
    const [checkResult, setCheckResult] = useState<HotkeyCheckResult | null>(null)
    const [message, setMessage] = useState("")
    const [isSaving, setIsSaving] = useState(false)
    const [expandedAction, setExpandedAction] = useState<HotkeyAction | null>(null)
    const hotkeyActionLabels = HOTKEY_ACTION_LABELS[settings.language]

    const loadBindings = useCallback(async (): Promise<HotkeyBindings | null> => {
        try {
            const result = await invoke<HotkeyBindings>('hotkey_get_bindings')
            setBindings(result)
            return result
        } catch (e) {
            setMessage(ui.hotkeys.loadFailed + String(e))
            return null
        }
    }, [ui.hotkeys.loadFailed])

    useEffect(() => {
        loadBindings()
    }, [loadBindings])

    useEffect(() => {
        if (!captureAction) return

        const onKeyDown = async (event: KeyboardEvent) => {
            event.preventDefault()
            event.stopPropagation()

            if (event.key === 'Escape') {
                setCaptureAction(null)
                setCandidateShortcut(null)
                setCheckResult(null)
                setMessage("")
                return
            }

            const shortcut = keyboardEventToShortcut(event)
            if (!shortcut) {
                setMessage(ui.hotkeys.pressCombination)
                return
            }

            setCandidateShortcut(shortcut)
            try {
                const result = await invoke<HotkeyCheckResult>('hotkey_check', {
                    action: captureAction,
                    shortcut,
                })
                setCheckResult(result)
                setMessage(hotkeyCheckMessage(result, hotkeyActionLabels, ui))
            } catch (e) {
                setCheckResult(null)
                setMessage(ui.hotkeys.checkFailed + String(e))
            }
        }

        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
    }, [captureAction, hotkeyActionLabels, ui])

    const beginCapture = (action: HotkeyAction) => {
        setCaptureAction(action)
        setCandidateShortcut(null)
        setCheckResult(null)
        setMessage(ui.hotkeys.pressCancel)
    }

    const applyShortcut = async () => {
        if (isSaving || !bindings || !captureAction || !candidateShortcut || !checkResult?.available) return
        setIsSaving(true)
        try {
            await invoke('hotkey_apply', {
                action: captureAction,
                config: captureAction === 'new_note'
                    ? { shortcut: candidateShortcut, new_note_trigger: 'shortcut' }
                    : { shortcut: candidateShortcut },
            })
            const nextBindings = await loadBindings()
            if (nextBindings) await syncSettingsStore(settings, saveSettings, nextBindings)
            setCaptureAction(null)
            setCandidateShortcut(null)
            setCheckResult(null)
            setMessage(ui.common.saved)
        } catch (e) {
            setMessage(ui.common.saveFailed + String(e))
        } finally {
            setIsSaving(false)
        }
    }

    const applyNewNoteTrigger = async (trigger: NewNoteTrigger) => {
        if (!bindings || isSaving) return
        setIsSaving(true)
        try {
            await invoke('hotkey_apply', {
                action: 'new_note',
                config: trigger === 'shortcut'
                    ? { shortcut: bindings.new_note, new_note_trigger: 'shortcut' }
                    : { new_note_trigger: trigger },
            })
            const nextBindings = await loadBindings()
            if (nextBindings) await syncSettingsStore(settings, saveSettings, nextBindings)
            setMessage(ui.common.saved)
        } catch (e) {
            setMessage(ui.common.saveFailed + String(e))
        } finally {
            setIsSaving(false)
        }
    }

    const setHotkeyEnabled = async (action: HotkeyAction, enabled: boolean) => {
        if (isSaving) return;
        setCaptureAction(null);
        setIsSaving(true);
        try {
            await invoke('hotkey_apply', { action, config: { enabled } });
            const nextBindings = await loadBindings();
            if (nextBindings) await syncSettingsStore(settings, saveSettings, nextBindings);
            setMessage(ui.common.saved);
        } catch (e) { setMessage(ui.common.saveFailed + String(e)); }
        finally { setIsSaving(false); }
    };

    const updateQuickLauncherTripleRightClick = async (enabled: boolean) => {
        setIsSaving(true)
        try {
            await saveSettings({
                ...settings,
                quick_launcher_triple_right_click: enabled,
            })
            setMessage(ui.common.saved)
        } catch (e) {
            setMessage(ui.common.saveFailed + String(e))
        } finally {
            setIsSaving(false)
        }
    }

    if (!bindings) {
        return <div className="text-sm text-muted-foreground">{ui.hotkeys.loading}</div>
    }

    return (
        <div className="space-y-6">
            <div className="mb-8">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{ui.hotkeys.title}</h2>
                <p className="text-gray-500 text-sm">{ui.hotkeys.description}</p>
            </div>
            <Separator />

            <div className="space-y-4">
                <HotkeyShortcutRow
                    number="1"
                    title={ui.hotkeys.newTitle}
                    description={ui.hotkeys.newDescription}
                    shortcut={bindings.new_note_trigger === 'shortcut' ? bindings.new_note : bindings.new_note_trigger === 'double_ctrl' ? ui.hotkeys.doubleCtrl : ui.hotkeys.doubleShift}
                    defaultShortcut="Ctrl+N"
                    enabled={!bindings.disabled_hotkeys?.includes('new_note')}
                    saving={isSaving}
                    onEnabledChange={(enabled) => setHotkeyEnabled('new_note', enabled)}
                    expanded={expandedAction === 'new_note'}
                    onToggle={() => setExpandedAction(expandedAction === 'new_note' ? null : 'new_note')}
                    ui={ui}
                >
                    <div className="space-y-3">

                    <label className="flex items-center justify-between gap-4 rounded-md border border-gray-100 bg-gray-50 px-4 py-3">
                        <div className="flex items-center gap-3">
                            <input
                                type="radio"
                                name="new-note-trigger"
                                checked={bindings.new_note_trigger === 'shortcut'}
                                disabled={isSaving}
                                onChange={() => applyNewNoteTrigger('shortcut')}
                            />
                            <div>
                                <p className="text-sm font-semibold text-gray-800">{ui.hotkeys.customKey}</p>
                                <p className="text-xs text-gray-500">{formatShortcutLabel(bindings.new_note)}</p>
                            </div>
                        </div>
                        <Button variant="outline" size="sm" onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            beginCapture('new_note')
                        }}>
                            {ui.hotkeys.change}
                        </Button>
                    </label>

                    <label className="flex items-start gap-3 rounded-md border border-gray-100 px-4 py-3">
                        <input
                            type="radio"
                            name="new-note-trigger"
                            className="mt-1"
                            checked={bindings.new_note_trigger === 'double_ctrl'}
                            disabled={isSaving}
                                onChange={() => applyNewNoteTrigger('double_ctrl')}
                        />
                        <div>
                            <p className="text-sm font-semibold text-gray-800">{ui.hotkeys.doubleCtrl}</p>
                            <p className="text-xs text-gray-500 mt-1">{ui.hotkeys.doublePressNote}</p>
                        </div>
                    </label>

                    <label className="flex items-start gap-3 rounded-md border border-gray-100 px-4 py-3">
                        <input
                            type="radio"
                            name="new-note-trigger"
                            className="mt-1"
                            checked={bindings.new_note_trigger === 'double_shift'}
                            disabled={isSaving}
                                onChange={() => applyNewNoteTrigger('double_shift')}
                        />
                        <div>
                            <p className="text-sm font-semibold text-gray-800">{ui.hotkeys.doubleShift}</p>
                            <p className="text-xs text-gray-500 mt-1">{ui.hotkeys.doublePressNote}</p>
                        </div>
                    </label>
                    </div>
                </HotkeyShortcutRow>

                <HotkeyShortcutRow
                    number="2"
                    title={ui.hotkeys.launcherTitle}
                    description={ui.hotkeys.launcherDescription}
                    shortcut={bindings.quick_launcher}
                    defaultShortcut="Ctrl+P"
                    enabled={!bindings.disabled_hotkeys?.includes('quick_launcher')}
                    saving={isSaving}
                    onEnabledChange={(enabled) => setHotkeyEnabled('quick_launcher', enabled)}
                    expanded={expandedAction === 'quick_launcher'}
                    onToggle={() => setExpandedAction(expandedAction === 'quick_launcher' ? null : 'quick_launcher')}
                    ui={ui}
                >
                    <Button variant="outline" size="sm" disabled={isSaving} onClick={() => beginCapture('quick_launcher')}>{ui.hotkeys.changeKey}</Button>
                    <div className="mt-4 flex items-center justify-between rounded-md bg-gray-50 px-4 py-3">
                        <div>
                            <p className="text-sm font-semibold text-gray-800">{ui.hotkeys.tripleClick}</p>
                            <p className="mt-1 text-xs text-gray-500">{ui.hotkeys.tripleClickDescription}</p>
                        </div>
                        <Switch checked={settings.quick_launcher_triple_right_click ?? false} disabled={isSaving} onCheckedChange={updateQuickLauncherTripleRightClick} />
                    </div>
                </HotkeyShortcutRow>
                <HotkeyShortcutRow
                    number="3"
                    title={ui.hotkeys.arrangeTitle}
                    description={ui.hotkeys.arrangeDescription}
                    shortcut={bindings.arrange}
                    defaultShortcut="Ctrl+Shift+L"
                    enabled={!bindings.disabled_hotkeys?.includes('arrange')}
                    saving={isSaving}
                    onEnabledChange={(enabled) => setHotkeyEnabled('arrange', enabled)}
                    expanded={expandedAction === 'arrange'}
                    onToggle={() => setExpandedAction(expandedAction === 'arrange' ? null : 'arrange')}
                    ui={ui}
                >
                    <Button variant="outline" size="sm" disabled={isSaving} onClick={() => beginCapture('arrange')}>{ui.hotkeys.changeKey}</Button>
                </HotkeyShortcutRow>
                <HotkeyShortcutRow
                    number="4"
                    title={ui.hotkeys.visibilityTitle}
                    description={ui.hotkeys.visibilityDescription}
                    shortcut={bindings.toggle_visibility}
                    defaultShortcut="Ctrl+Shift+H"
                    enabled={!bindings.disabled_hotkeys?.includes('toggle_visibility')}
                    saving={isSaving}
                    onEnabledChange={(enabled) => setHotkeyEnabled('toggle_visibility', enabled)}
                    expanded={expandedAction === 'toggle_visibility'}
                    onToggle={() => setExpandedAction(expandedAction === 'toggle_visibility' ? null : 'toggle_visibility')}
                    ui={ui}
                >
                    <Button variant="outline" size="sm" disabled={isSaving} onClick={() => beginCapture('toggle_visibility')}>{ui.hotkeys.changeKey}</Button>
                </HotkeyShortcutRow>

                <LocalShortcutRow number="5" title={ui.hotkeys.bold} description={ui.hotkeys.boldDescription} settingKey="shortcut_bold" defaultShortcut="Ctrl+B" settings={settings} saveSettings={saveSettings} ui={ui} />
                <LocalShortcutRow number="6" title={ui.hotkeys.heading} description={ui.hotkeys.headingDescription} settingKey="shortcut_heading" defaultShortcut="Ctrl+H" settings={settings} saveSettings={saveSettings} ui={ui} />
                <LocalShortcutRow number="7" title={ui.hotkeys.bullets} description={ui.hotkeys.bulletsDescription} settingKey="shortcut_bullet_list" defaultShortcut="Ctrl+L" settings={settings} saveSettings={saveSettings} ui={ui} />
                <LocalShortcutRow number="8" title={ui.hotkeys.checkbox} description={ui.hotkeys.checkboxDescription} settingKey="shortcut_checkbox" defaultShortcut="Ctrl+Shift+C" settings={settings} saveSettings={saveSettings} ui={ui} />

                {captureAction && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                        <div className="flex items-center justify-between gap-4">
                            <div>
                                <p className="text-sm font-bold text-blue-950">{hotkeyActionLabels[captureAction]}{ui.hotkeys.changeSuffix}</p>
                                <p className="text-sm text-blue-800 mt-1">
                                    {candidateShortcut ? formatShortcutLabel(candidateShortcut) : ui.hotkeys.press}
                                </p>
                                {message && (
                                    <p className={`mt-2 text-sm ${checkResult?.available ? 'text-green-700' : checkResult ? 'text-red-700' : 'text-blue-700'}`}>
                                        {message}
                                    </p>
                                )}
                            </div>
                            <div className="flex gap-2">
                                <Button variant="ghost" size="sm" onClick={() => {
                                    setCaptureAction(null)
                                    setCandidateShortcut(null)
                                    setCheckResult(null)
                                    setMessage("")
                                }}>
                                    {ui.common.cancel}
                                </Button>
                                <Button size="sm" disabled={!checkResult?.available || isSaving} onClick={applyShortcut}>
                                    {isSaving ? ui.common.saving : ui.common.save}
                                </Button>
                            </div>
                        </div>
                    </div>
                )}

                {!captureAction && message && (
                    <p className="text-sm text-gray-600">{message}</p>
                )}
            </div>
        </div>
    )
}

function LocalShortcutRow({ number, title, description, settingKey, defaultShortcut, settings, saveSettings, ui }: {
    number: string; title: string; description: string;
    settingKey: 'shortcut_bold' | 'shortcut_heading' | 'shortcut_bullet_list' | 'shortcut_checkbox';
    defaultShortcut: string; settings: AppSettings; saveSettings: (settings: AppSettings) => Promise<void>;
    ui: SettingsPageText;
}) {
    const [capturing, setCapturing] = useState(false)
    const action = `editor_${settingKey.replace('shortcut_', '')}`
    const [enabled, setEnabled] = useState(!settings.disabled_editor_hotkeys?.includes(action))
    const [saving, setSaving] = useState(false)
    useEffect(() => { setEnabled(!settings.disabled_editor_hotkeys?.includes(action)) }, [settings.disabled_editor_hotkeys, action])
    const setEditorEnabled = async (next: boolean) => {
        if (saving) return
        setSaving(true)
        try {
            await invoke('set_editor_hotkey_enabled', { action, enabled: next })
            setEnabled(next)
        } catch (error) { window.alert(ui.common.saveFailed + String(error)) }
        finally { setSaving(false) }
    }
    const shortcut = settings[settingKey] ?? defaultShortcut.toLowerCase()
    useEffect(() => {
        if (!capturing) return
        const handler = (event: KeyboardEvent) => {
            event.preventDefault(); event.stopPropagation()
            if (event.key === 'Escape') { setCapturing(false); return }
            const next = keyboardEventToShortcut(event)
            if (!next) return
            const shortcutKeys: Array<keyof AppSettings> = [
                'shortcut_new_note', 'shortcut_quick_launcher', 'shortcut_arrange', 'shortcut_toggle_visibility',
                'shortcut_bold', 'shortcut_heading', 'shortcut_bullet_list', 'shortcut_checkbox',
            ]
            const otherShortcuts = shortcutKeys.filter((key) => key !== settingKey).map((key) => typeof settings[key] === 'string' ? settings[key] as string : undefined)
            if (hasShortcutConflict(next, otherShortcuts)) {
                window.alert(ui.hotkeys.conflict)
                setCapturing(false)
                return
            }
            void saveSettings({ ...settings, [settingKey]: next }).finally(() => setCapturing(false))
        }
        window.addEventListener('keydown', handler, true)
        return () => window.removeEventListener('keydown', handler, true)
    }, [capturing, saveSettings, settingKey, settings, ui.hotkeys.conflict])
    return <HotkeyShortcutRow number={number} title={title} description={description} shortcut={shortcut} defaultShortcut={defaultShortcut} enabled={enabled} saving={saving} onEnabledChange={setEditorEnabled} expanded={capturing} onToggle={() => setCapturing(!capturing)} ui={ui}>
        <div className="flex items-center justify-between gap-4">
            <Button variant="outline" size="sm" onClick={() => setCapturing(true)}>{capturing ? ui.hotkeys.pressKey : ui.hotkeys.changeKey}</Button>
        </div>
    </HotkeyShortcutRow>
}

function CrystalFormatSection({ language, ui }: { language: Language; ui: SettingsPageText }) {
    const [formats, setFormats] = useState<CrystalFormats | null>(null)
    const [activeType, setActiveType] = useState<CrystalType>('recipe')
    const [message, setMessage] = useState("")
    const [isSaving, setIsSaving] = useState(false)

    useEffect(() => {
        let cancelled = false
        loadCrystalFormats()
            .then((loaded) => {
                if (!cancelled) setFormats(localizeDefaultCrystalFormatsIfUntouched(loaded, language))
            })
            .catch((e) => {
                console.error('[CrystalFormatSection] Failed to load formats:', e)
                if (!cancelled) {
                    setFormats(cloneCrystalFormats(DEFAULT_CRYSTAL_FORMATS))
                    setMessage(ui.templates.loadFailed)
                }
            })
        return () => { cancelled = true }
    }, [language, ui.templates.loadFailed])

    const updateActiveFormat = useCallback((updater: (format: CrystalTypeFormat) => CrystalTypeFormat) => {
        setFormats((current) => current ? {
            ...current,
            [activeType]: updater(current[activeType]),
        } : current)
        setMessage("")
    }, [activeType])

    const updateSection = (index: number, patch: Partial<CrystalSectionConfig>) => {
        updateActiveFormat((format) => ({
            sections: format.sections.map((section, sectionIndex) => {
                if (sectionIndex !== index) return { ...section }
                const next = { ...section, ...patch }
                return next.slot === 'history' ? { ...next, tracked: false } : next
            }),
        }))
    }

    const resetCurrentType = () => {
        if (!window.confirm(`${ui.templates.types[activeType]}${ui.templates.resetConfirmSuffix}`)) return
        updateActiveFormat(() => resetCrystalTypeFormat(activeType, language))
        setMessage(ui.templates.resetDone)
    }

    const handleSave = async () => {
        if (!formats || isSaving) return
        const trimmed = cloneCrystalFormats(formats)
        for (const type of Object.keys(CRYSTAL_TYPE_LABELS) as CrystalType[]) {
            for (const section of trimmed[type].sections) {
                section.label = section.label.trim()
                if (!section.label) {
                    setMessage(ui.templates.emptyLabel)
                    return
                }
                if (section.slot === 'history') {
                    section.tracked = false
                }
            }
        }

        setIsSaving(true)
        try {
            const normalized = normalizeCrystalFormats(trimmed)
            await saveCrystalFormats(normalized)
            setFormats(cloneCrystalFormats(normalized))
            setMessage(ui.common.saved)
        } catch (e) {
            console.error('[CrystalFormatSection] Failed to save formats:', e)
            setMessage(ui.common.saveFailed + String(e))
        } finally {
            setIsSaving(false)
        }
    }

    if (!formats) {
        return <div className="text-sm text-muted-foreground">{ui.templates.loading}</div>
    }

    const format = formats[activeType]

    return (
        <div className="space-y-6">
            <div className="mb-8">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{ui.templates.title}</h2>
                <p className="text-gray-500 text-sm">{ui.templates.description}</p>
            </div>
            <Separator />

            <div className="rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                {ui.templates.notice}
            </div>

            <div className="grid gap-4">
                {(Object.keys(CRYSTAL_TYPE_LABELS) as CrystalType[]).map((type, index) => (
                    <Button
                        key={type}
                        type="button"
                        variant={activeType === type ? "default" : "outline"}
                        className={`h-auto justify-start rounded-xl p-5 text-left ${activeType === type ? '' : 'bg-white'}`}
                        onClick={() => {
                            setActiveType(type)
                            setMessage("")
                        }}
                    >
                        <span className={`mr-4 flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${activeType === type ? 'bg-white text-slate-950' : 'bg-slate-950 text-white'}`}>{index + 1}</span>
                        <span>
                            <span className="block text-base font-bold">{ui.templates.types[type]}{ui.templates.suffix}</span>
                            <span className={`mt-1 block text-sm font-normal ${activeType === type ? 'text-slate-200' : 'text-slate-500'}`}>{ui.templates.cardDescription}</span>
                        </span>
                        <span className="ml-auto flex items-center text-sm font-semibold">{ui.common.details}<ChevronRight className={`ml-1 h-4 w-4 transition-transform ${activeType === type ? 'rotate-90' : ''}`} /></span>
                    </Button>
                ))}
            </div>

            <div className="rounded-lg border p-4 space-y-3">
                <p className="text-xs text-slate-500">{ui.templates.fixedHelp}</p>
                <p className="text-xs text-slate-500">{ui.templates.trackHelp}</p>
                {format.sections.map((section, index) => {
                    const isFree = section.slot === 'free'
                    const isHistory = section.slot === 'history'
                    const canMoveUp = isFree && index > 1
                    const canMoveDown = isFree && format.sections[index + 1]?.slot !== 'history'

                    return (
                        <div key={`${section.slot}-${index}`} className="flex items-center gap-3 rounded-md border border-gray-100 bg-gray-50 px-3 py-2">
                            <div className="flex w-16 shrink-0 items-center gap-1">
                                {isFree ? (
                                    <>
                                        <button
                                            type="button"
                                            className="text-xs text-gray-500 disabled:opacity-30"
                                            disabled={!canMoveUp}
                                            onClick={() => updateActiveFormat((current) => moveFreeSection(current, index, 'up'))}
                                            aria-label={ui.templates.moveUp}
                                        >
                                            ▲
                                        </button>
                                        <button
                                            type="button"
                                            className="text-xs text-gray-500 disabled:opacity-30"
                                            disabled={!canMoveDown}
                                            onClick={() => updateActiveFormat((current) => moveFreeSection(current, index, 'down'))}
                                            aria-label={ui.templates.moveDown}
                                        >
                                            ▼
                                        </button>
                                    </>
                                ) : (
                                    <span className="text-sm text-gray-400" title={ui.templates.fixed}>🔒</span>
                                )}
                            </div>

                            <Input
                                value={section.label}
                                onChange={(event) => updateSection(index, { label: event.target.value })}
                                className="h-9 flex-1 bg-white"
                            />

                            <span className="w-16 shrink-0 rounded-full border border-gray-200 bg-white px-2 py-1 text-center text-xs font-bold text-gray-600">
                                {ui.templates.roles[section.slot]}
                            </span>

                            <label className="flex w-24 shrink-0 items-center gap-2 text-sm text-gray-600">
                                <input
                                    type="checkbox"
                                    checked={!isHistory && section.tracked}
                                    disabled={isHistory}
                                    onChange={(event) => updateSection(index, { tracked: event.target.checked })}
                                />
                                {ui.templates.tracked}
                            </label>

                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={!isFree}
                                onClick={() => updateActiveFormat((current) => removeFreeSection(current, index))}
                                className="shrink-0 text-red-500 disabled:text-gray-300"
                            >
                                {ui.common.delete}
                            </Button>
                        </div>
                    )
                })}

                <div className="flex flex-wrap gap-2 pt-2">
                    {activeType === 'recipe' && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={format.sections.some((section) => section.label === ui.templates.prerequisiteLabel)}
                            onClick={() => updateActiveFormat((current) => addNamedFreeSection(current, ui.templates.prerequisiteLabel))}
                        >
                            {ui.templates.prerequisite}
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => updateActiveFormat((current) => addFreeSection(current, ui.templates.newSection))}
                    >
                        {ui.templates.addFree}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetCurrentType}
                    >
                        {ui.templates.reset}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        onClick={handleSave}
                        disabled={isSaving}
                    >
                        <Save className="mr-2 h-4 w-4" />
                        {isSaving ? ui.common.saving : ui.common.save}
                    </Button>
                </div>

                {message && (
                    <p className="text-sm text-muted-foreground">{message}</p>
                )}
            </div>
        </div>
    )
}

async function syncSettingsStore(settings: AppSettings, saveSettings: (settings: AppSettings) => Promise<void>, bindings: HotkeyBindings) {
    await saveSettings({
        ...settings,
        disabled_hotkeys: bindings.disabled_hotkeys ?? [],
        shortcut_new_note: bindings.new_note,
        new_note_trigger: bindings.new_note_trigger,
        shortcut_toggle_visibility: bindings.toggle_visibility,
        shortcut_arrange: bindings.arrange,
        shortcut_quick_launcher: bindings.quick_launcher,
    })
}

function HotkeyShortcutRow({ number, title, description, shortcut, defaultShortcut, expanded, onToggle, children, ui, enabled = true, saving = false, onEnabledChange }: {
    enabled?: boolean;
    saving?: boolean;
    onEnabledChange?: (enabled: boolean) => void;
    number: string;
    title: string;
    description: string;
    shortcut: string;
    defaultShortcut: string;
    expanded: boolean;
    onToggle: () => void;
    children: React.ReactNode;
    ui: SettingsPageText;
}) {
    return (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <div className="flex flex-col items-stretch gap-3 p-5 lg:flex-row lg:items-center lg:justify-between lg:gap-5">
                <div className="flex min-w-0 items-start gap-4">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">{number}</span>
                    <div>
                        <Label className="text-base font-bold text-gray-900">{title}</Label>
                        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-3 lg:shrink-0 lg:gap-5">
                    <div className="text-right">
                        <p className="text-xs text-gray-500">{ui.common.current}</p>
                        <code className="text-sm font-semibold text-gray-900">{enabled ? formatShortcutLabel(shortcut) : ui.hotkeys.disabled}</code>
                        <p className="mt-1 text-xs text-gray-500">{ui.common.defaultLabel} {formatShortcutLabel(defaultShortcut)}</p>
                    </div>
                    {onEnabledChange && <div className="flex flex-col items-center gap-1">
                        <span className="text-xs font-semibold text-gray-700">{enabled ? ui.hotkeys.enabledState : ui.hotkeys.disabledState}</span>
                        <Switch aria-label={title + ' ' + ui.hotkeys.enable} checked={enabled} disabled={saving} onCheckedChange={onEnabledChange} />
                        <span className="max-w-[140px] text-center text-xs text-gray-600">{enabled ? ui.hotkeys.disableHint : ui.hotkeys.enableHint}</span>
                    </div>}
                    <Button variant="ghost" size="sm" onClick={onToggle} aria-expanded={expanded}>
                        {ui.common.details}
                        <ChevronRight className={`ml-1 h-4 w-4 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                    </Button>
                </div>
            </div>
            {expanded && <div className="border-t border-gray-100 bg-slate-50/70 p-5">{children}</div>}
        </div>
    )
}

function SettingsItemCard({ number, title, description, current, children, important = false }: {
    number: number;
    title: string;
    description: string;
    current?: string;
    children: React.ReactNode;
    important?: boolean;
}) {
    const language = React.useContext(SettingsLanguageContext)
    return (
        <details className={`group overflow-hidden rounded-xl border bg-white ${important ? 'border-blue-300 shadow-sm' : 'border-slate-200'}`}>
            <summary className="flex cursor-pointer list-none items-center gap-4 p-5 hover:bg-slate-50/70">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${important ? 'bg-blue-700' : 'bg-slate-950'}`}>{number}</span>
                <div className="min-w-0 flex-1">
                    <div className="text-base font-bold text-slate-950">{title}</div>
                    <p className="mt-1 text-sm text-slate-500">{description}</p>
                </div>
                {current && <span className="max-w-56 truncate text-right text-sm font-medium text-slate-700">{current}</span>}
                <span className="flex items-center text-sm font-semibold text-slate-700">
                    {language === 'en' ? 'Details' : '詳細'}<ChevronRight className="ml-1 h-4 w-4 transition-transform group-open:rotate-90" />
                </span>
            </summary>
            <div className="border-t border-slate-100 bg-slate-50/60 p-5">{children}</div>
        </details>
    )
}

function hotkeyCheckMessage(result: HotkeyCheckResult, labels: Record<HotkeyAction, string>, ui: SettingsPageText): string {
    if (result.reason === 'ok' || result.reason === 'self') return ui.hotkeys.available
    if (result.reason === 'reserved') return ui.hotkeys.reserved
    if (result.reason === 'internal' && result.conflict_action) {
        return `${ui.hotkeys.internalPrefix}${labels[result.conflict_action]}${ui.hotkeys.internalSuffix}`
    }
    return ui.hotkeys.external
}

function GeneralSection({ settings, onUpdate, t }: SectionProps) {
    const isEnglish = settings.language === 'en'
    const selectedTheme = normalizeSettingsTheme(settings.settings_theme)
    const [startupDistribution, setStartupDistribution] = useState<"unknown" | "desktop" | "msix">("unknown")
    const [startupState, setStartupState] = useState("desktop")
    const [startupMessage, setStartupMessage] = useState("")
    const [desktopShortcutExists, setDesktopShortcutExists] = useState(false)
    const [desktopShortcutBusy, setDesktopShortcutBusy] = useState(false)
    const [desktopShortcutMessage, setDesktopShortcutMessage] = useState("")
    const startupDisabledByUserMessage = t('settings.general.autoStartDisabledByUser')

    useEffect(() => {
        let cancelled = false

        const loadStartupState = async () => {
            try {
                const { invoke } = await import("@tauri-apps/api/core")
                const distribution = await invoke<string>("fusen_get_distribution_info")
                const shortcutExists = await invoke<boolean>("fusen_get_desktop_shortcut_state")
                if (cancelled) return
                setDesktopShortcutExists(shortcutExists)

                if (distribution !== "msix") {
                    setStartupDistribution("desktop")
                    setStartupState("desktop")
                    return
                }

                const state = await invoke<string>("fusen_get_startup_state")
                if (cancelled) return
                setStartupDistribution("msix")
                setStartupState(state)
                setStartupMessage(state === "disabled_by_user"
                    ? startupDisabledByUserMessage
                    : "")
            } catch (e) {
                console.error("[AutoStart] Failed to load startup state:", e)
                if (!cancelled) setStartupDistribution("desktop")
            }
        }

        loadStartupState()
        return () => { cancelled = true }
    }, [startupDisabledByUserMessage])

    const autoStartChecked = startupDistribution === "msix"
        ? startupState === "enabled"
        : settings.auto_start

    const openStartupSettings = async () => {
        try {
            await invoke("fusen_open_startup_settings")
        } catch (e) {
            console.error("[AutoStart] Failed to open Windows startup settings:", e)
            setStartupMessage(isEnglish
                ? 'Could not open Windows Startup Apps. Press Ctrl + Shift + Esc, then select Startup apps.'
                : 'Windows のスタートアップ設定を開けませんでした。Ctrl + Shift + Esc を押して「スタートアップ アプリ」を開いてください。')
        }
    }

    const createDesktopShortcut = async () => {
        setDesktopShortcutBusy(true)
        setDesktopShortcutMessage("")
        try {
            const { invoke } = await import("@tauri-apps/api/core")
            const path = await invoke<string>("fusen_create_desktop_shortcut")
            await invoke("fusen_mark_desktop_shortcut_prompted")
            setDesktopShortcutExists(true)
            setDesktopShortcutMessage(isEnglish ? `Created: ${path}` : `作成しました: ${path}`)
        } catch (e) {
            setDesktopShortcutMessage(isEnglish ? 'Could not create the shortcut. Please try again.' : `作成できませんでした: ${String(e)}`)
        } finally {
            setDesktopShortcutBusy(false)
        }
    }

    const removeDesktopShortcut = async () => {
        setDesktopShortcutBusy(true)
        setDesktopShortcutMessage("")
        try {
            const { invoke } = await import("@tauri-apps/api/core")
            await invoke("fusen_remove_desktop_shortcut")
            setDesktopShortcutExists(false)
            setDesktopShortcutMessage(isEnglish ? "Removed from the desktop." : "デスクトップから削除しました。")
        } catch (e) {
            setDesktopShortcutMessage(isEnglish ? 'Could not remove the shortcut. Please try again.' : `削除できませんでした: ${String(e)}`)
        } finally {
            setDesktopShortcutBusy(false)
        }
    }

    return (
        <div className="space-y-6">
            <div className="mb-8">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{t('settings.general.title')}</h2>
                <p className="text-gray-500 text-sm">{t('settings.general.description')}</p>
            </div>
            <Separator />
            <div className="grid gap-4">
                <SettingsItemCard number={1} title={t('settings.general.language')} description={isEnglish ? 'Choose the language used throughout the app.' : '画面に表示する言語を選びます。'} current={settings.language === 'ja' ? '日本語' : 'English'}>
                <div className="grid gap-2">
                    <Label>{t('settings.general.language')}</Label>
                    <div className="flex gap-2">
                        <Button
                            variant={settings.language === "ja" ? "default" : "outline"}
                            className="w-32 justify-start"
                            onClick={() => { onUpdate("language", "ja"); trackLocalUsageOnce('language_switch'); }}
                        >
                            <Globe className="mr-2 h-4 w-4" /> {isEnglish ? 'Japanese' : '日本語'}
                        </Button>
                        <Button
                            variant={settings.language === "en" ? "default" : "ghost"}
                            className="w-32 justify-start"
                            onClick={() => { onUpdate("language", "en"); trackLocalUsageOnce('language_switch'); }}
                        >
                            English
                        </Button>
                    </div>
                </div>
                </SettingsItemCard>

                {/* 自動起動スイッチ */}
                <SettingsItemCard number={2} title={t('settings.general.autoStart')} description={t('settings.general.autoStartDesc')} current={autoStartChecked ? (isEnglish ? 'On' : 'オン') : (isEnglish ? 'Off' : 'オフ')}>
                <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                        <Label className="text-base">{t('settings.general.autoStart')}</Label>
                        <p className="text-sm text-muted-foreground">{t('settings.general.autoStartDesc')}</p>
                        {startupMessage && (
                            <div className="pt-2">
                                <p className="text-sm text-amber-700">{startupMessage}</p>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="mt-2"
                                    onClick={openStartupSettings}
                                >
                                    <ExternalLink className="mr-2 h-4 w-4" />
                                    {t('settings.general.openWindowsStartupSettings')}
                                </Button>
                            </div>
                        )}
                    </div>
                    <Switch
                        checked={autoStartChecked}
                        disabled={startupDistribution === "unknown"}
                        onCheckedChange={async (val) => {
                            if (startupDistribution === "msix") {
                                try {
                                    const { invoke } = await import("@tauri-apps/api/core")
                                    const state = await invoke<string>("fusen_set_startup_enabled", { enabled: val })
                                    setStartupState(state)
                                    setStartupMessage(state === "disabled_by_user"
                                        ? t('settings.general.autoStartDisabledByUser')
                                        : "")
                                    onUpdate("auto_start", state === "enabled")
                                } catch (e) {
                                    console.error("[AutoStart] Failed to set MSIX startup task:", e)
                                }
                                return
                            }

                            onUpdate("auto_start", val)
                            // autostart pluginを呼び出し
                            try {
                                const { enable, disable } = await import("@tauri-apps/plugin-autostart")
                                if (val) {
                                    await enable()
                                    trackLocalUsageOnce('autostart_enable')
                                    console.log("[AutoStart] Enabled")
                                } else {
                                    await disable()
                                    console.log("[AutoStart] Disabled")
                                }
                            } catch (e) {
                                console.error("[AutoStart] Failed to set autostart:", e)
                            }
                        }}
                    />
                </div>
                </SettingsItemCard>



                <SettingsItemCard number={3} title={isEnglish ? 'Desktop Shortcut' : 'デスクトップショートカット'} description={isEnglish ? 'Manage the shortcut used to launch the app from the desktop or an external launcher.' : 'デスクトップや外部ランチャーから起動するためのショートカットを管理します。'} current={desktopShortcutExists ? (isEnglish ? 'Created' : '作成済み') : (isEnglish ? 'Not created' : '未作成')}>
                    <div className="space-y-3">
                        <div>
                            <Label className="text-base">{startupDistribution === 'msix' ? (isEnglish ? 'Ore No Fusen (Store)' : '俺の付箋（Store版）') : (isEnglish ? 'Ore No Fusen' : '俺の付箋')}</Label>
                            <p className="text-sm text-muted-foreground">{isEnglish ? 'The Store shortcut uses a distinct name and remains valid after app updates.' : 'Store版は従来版と区別できる名前で作成します。アプリ更新後も同じショートカットを使えます。'}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button onClick={createDesktopShortcut} disabled={desktopShortcutBusy || startupDistribution === 'unknown'}>
                                {desktopShortcutExists ? (isEnglish ? 'Recreate Shortcut' : 'ショートカットを作り直す') : (isEnglish ? 'Create Shortcut' : 'ショートカットを作成')}
                            </Button>
                            {desktopShortcutExists && (
                                <Button variant="outline" onClick={removeDesktopShortcut} disabled={desktopShortcutBusy}>
                                    {isEnglish ? 'Remove Shortcut' : 'ショートカットを削除'}
                                </Button>
                            )}
                        </div>
                        {desktopShortcutMessage && <p className="text-sm text-slate-600 break-all">{desktopShortcutMessage}</p>}
                    </div>
                </SettingsItemCard>

                {/* 効果音スイッチ */}
                <SettingsItemCard number={4} title={t('settings.general.sound')} description={t('settings.general.soundDesc')} current={settings.sound_enabled ? (isEnglish ? 'On' : 'オン') : (isEnglish ? 'Off' : 'オフ')}>
                <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                        <Label className="text-base">{t('settings.general.sound')}</Label>
                        <p className="text-sm text-muted-foreground">{t('settings.general.soundDesc')}</p>
                    </div>
                    <Switch
                        checked={settings.sound_enabled}
                        onCheckedChange={(val) => onUpdate("sound_enabled", val)}
                    />
                </div>
                </SettingsItemCard>
                <SettingsItemCard number={5} title={isEnglish ? 'Sounds by action' : '場面ごとの効果音'} description={isEnglish ? 'Choose an included sound or silence for each action.' : '操作ごとに内蔵音または無音を選び、すぐ試聴できます。'}>
                    <div className="space-y-3">
                        {([['create', isEnglish ? 'New note' : '新規作成'], ['duplicate', isEnglish ? 'Duplicate' : '複製'], ['archive', isEnglish ? 'Archive' : 'アーカイブ'], ['delete', isEnglish ? 'Delete' : '削除'], ['checkbox', isEnglish ? 'Checkbox complete' : 'チェック完了'], ['pin', isEnglish ? 'Pin' : 'ピン止め'], ['unpin', isEnglish ? 'Unpin' : 'ピン解除'], ['alarm', isEnglish ? 'Alarm' : 'アラーム']] as const).map(([scene, label]) => {
                            const key = `sound_${scene}` as const;
                            const presets = scene === 'alarm' ? ['standard', 'silent', 'alternate'] as const : scene === 'create' || scene === 'duplicate' ? ['standard', 'silent', 'wood', 'typewriter'] as const : scene === 'delete' ? ['standard', 'silent', 'modern', 'wood', 'typewriter'] as const : ['standard', 'silent', 'soft', 'modern', 'wood'] as const;
                            const sharedDefaultHint = (preset: string) => preset === 'soft'
                                ? (isEnglish ? ' (Delete default sound)' : '（削除のデフォルト音）')
                                : preset === 'modern'
                                    ? (isEnglish ? ' (New note / Duplicate default sound)' : '（新規作成・複製のデフォルト音）')
                                    : '';
                            return <div key={scene} className="flex flex-wrap items-center justify-between gap-2"><Label>{label}</Label><div className="flex gap-2"><select className="h-9 rounded-md border px-2 text-sm" value={settings[key]} onChange={(event) => { onUpdate(key, event.target.value); trackLocalUsageOnce('sound_effect'); }}>{presets.map((preset) => <option key={preset} value={preset}>{preset === 'standard' ? (isEnglish ? 'Default' : 'デフォルト') : preset === 'silent' ? (isEnglish ? 'None' : 'なし') : preset === 'alternate' ? (isEnglish ? 'Recommended 1' : 'おすすめ1') : `${isEnglish ? 'Recommended' : 'おすすめ'} ${(presets as readonly string[]).indexOf(preset) - 1}${sharedDefaultHint(preset)}`}</option>)}</select><Button type="button" variant="outline" size="sm" disabled={settings[key] === 'silent'} onClick={() => { trackLocalUsageOnce('sound_effect'); void playSoundPreview(scene as SoundScene, settings[key]); }}>{isEnglish ? 'Preview' : '試聴'}</Button></div></div>
                        })}
                    </div>
                </SettingsItemCard>
                <SettingsItemCard number={6} title={isEnglish ? 'Appearance theme' : '表示テーマ'} description={isEnglish ? 'Choose the brightness of the Settings screen only.' : '設定画面だけの明るさを選びます。付箋の色は変わりません。'} current={selectedTheme === 'light' ? (isEnglish ? 'Light' : 'ライト') : selectedTheme === 'dark' ? (isEnglish ? 'Dark' : 'ダーク') : (isEnglish ? 'System' : 'システムに合わせる')}>
                    <div className="grid gap-3">
                        <Label>{isEnglish ? 'Appearance theme' : '表示テーマ'}</Label>
                        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={isEnglish ? 'Appearance theme' : '表示テーマ'}>
                            {([
                                ['light', Sun, isEnglish ? 'Light' : 'ライト'],
                                ['dark', Moon, isEnglish ? 'Dark' : 'ダーク'],
                                ['system', Monitor, isEnglish ? 'System' : 'システムに合わせる'],
                            ] as const).map(([value, Icon, label]) => (
                                <Button key={value} type="button" variant={selectedTheme === value ? 'default' : 'outline'} className="justify-start" role="radio" aria-checked={selectedTheme === value} onClick={() => onUpdate('settings_theme', value)}>
                                    <Icon className="mr-2 h-4 w-4" />{label}
                                </Button>
                            ))}
                        </div>
                    </div>
                </SettingsItemCard>
                <SettingsItemCard number={7} title={isEnglish ? 'Font Size' : '文字サイズ'} description={isEnglish ? 'Adjust the text size used in sticky notes.' : '付箋本文の文字の大きさを調整します。'} current={`${settings.font_size}px`}>
            <section className="space-y-4">
                <div>
                    <h3 className="text-lg font-semibold text-slate-900">{t('settings.appearance.title')}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{t('settings.appearance.description')}</p>
                </div>
                <div className="flex justify-between">
                    <Label>{t('settings.appearance.fontSize')}</Label>
                    <span className="text-sm text-muted-foreground">{t('settings.appearance.fontSizeCurrent')}: {settings.font_size}px</span>
                </div>
                <Slider
                    defaultValue={[settings.font_size]}
                    value={[settings.font_size]}
                    max={32}
                    min={10}
                    step={1}
                    className="w-[60%]"
                    onValueChange={(vals) => onUpdate("font_size", vals[0])}
                />
                <div className="h-20 w-full rounded border p-4 flex items-center justify-center bg-muted/20">
                    <p style={{ fontSize: `${settings.font_size}px` }}>
                        {t('settings.appearance.preview')}
                    </p>
                </div>
            </section>
                </SettingsItemCard>
                <SettingsItemCard number={8} title={isEnglish ? 'Show startup screen' : '起動中の画面を表示する'} description={isEnglish ? 'Show the logo and progress while starting. Changes apply on the next launch.' : '起動中のロゴと進み具合を表示します。変更は次回起動から反映されます。'} current={settings.show_startup_screen !== false ? (isEnglish ? 'On' : 'オン') : (isEnglish ? 'Off' : 'オフ')}>
                  <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="show-startup-screen">{isEnglish ? 'Show startup screen' : '起動中の画面を表示する'}</Label>
                    <Switch id="show-startup-screen" checked={settings.show_startup_screen !== false} onCheckedChange={value=>onUpdate('show_startup_screen',value)} />
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">{isEnglish ? 'Notes are restored normally when off. Errors and required setup are still shown.' : 'オフでも付箋は通常どおり復元します。エラーや必要な設定は表示します。'}</p>
                </SettingsItemCard>
            </div>
        </div>
    )
}

function DataSection({
    settings,
    onUpdate,
    t,
    importSourcePath,
    setImportSourcePath,
    isImporting,
    setIsImporting,
    backupDestPath,
    setBackupDestPath,
    isBackingUp,
    setIsBackingUp,
    onUpdateMany,
}: DataSectionProps) {
    const isEnglish = settings.language === 'en'
    const [showPeriodicDetails, setShowPeriodicDetails] = useState(false)
    const [showOtherBackups, setShowOtherBackups] = useState(false)
    const [showManualBackup, setShowManualBackup] = useState(false)
    const [showImport, setShowImport] = useState(false)
    const handleSelectFolder = async () => {
        try {
            const { invoke } = await import("@tauri-apps/api/core")
            const folder = await invoke<string | null>("fusen_select_folder")
            if (folder) {
                onUpdate("base_path", folder)
                trackLocalUsageOnce('vault_change')
            }
        } catch (e) {
            console.error("フォルダ選択に失敗:", e)
            alert(isEnglish ? "Folder selection failed. Please try again." : "フォルダ選択に失敗しました: " + String(e))
        }
    }

    return (
        <div className="flex flex-col gap-8">
            <TrashRetentionSettings basePath={settings.base_path} language={settings.language} />
            <div className="order-1 mb-2">
                <h2 className="text-2xl font-bold tracking-tight text-slate-950 mb-2">{t('settings.data.title')}</h2>
                <p className="text-gray-500 text-sm">{t('settings.data.description')}</p>
                <div className="mt-6 flex items-center gap-4 rounded-xl border border-blue-200 border-l-4 border-l-blue-600 bg-white px-5 py-4 shadow-sm">
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-3 text-sm font-bold text-slate-950"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">1</span>{isEnglish ? 'Data Save Location (Most Important)' : 'データ保存先（最重要）'}</div>
                        <p className="mt-1 text-xs text-slate-500">{isEnglish ? 'Use this during initial setup or when changing where data is stored. Notes, images, and tags will use this location.' : 'いつ使う: 初回設定時と保存場所を変えたいとき。ここを変えると、付箋・画像・タグの保存先が切り替わります。'}</p>
                        <div className="mt-2 break-all font-mono text-sm font-medium text-slate-800">{settings.base_path || (isEnglish ? 'Not set' : '未設定')}</div>
                    </div>
                    <Button variant="outline" onClick={handleSelectFolder}>
                        <FolderOpen className="mr-2 h-4 w-4" />{isEnglish ? 'Change Save Location' : '保存場所を変更'}
                    </Button>
                </div>
            </div>
            <div className="order-3 rounded-xl rounded-b-none border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="mb-4 flex items-center gap-3 text-base font-bold text-slate-950"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-950 text-xs font-bold text-white">3</span>{t('settings.data.backup')}</h3>
                <h4 className="mb-1 text-sm font-semibold text-slate-900">{isEnglish ? 'Automatic Backup' : '自動バックアップ'}</h4>
                <p className="text-xs text-slate-500">{isEnglish ? 'Use this for routine data protection. At the configured interval, the app asks before creating one backup generation.' : 'いつ使う: 日常のデータ保護。設定した間隔で確認し、承認すると1世代のバックアップを作ります。'}</p>
            <div className="grid gap-0 divide-y divide-slate-100">
                <div className="flex items-center justify-between py-5">
                    <div className="pr-4">
                        <Label htmlFor="monthly-backup">{isEnglish ? 'Enable automatic backups' : '自動バックアップをする'}</Label>
                        <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">
                            {isEnglish ? 'Recommended. The app always asks before running a backup.' : 'おすすめは「する」。実行前に必ず確認します。'}
                        </p>
                    </div>
                    <Switch
                        id="monthly-backup"
                        checked={settings.monthly_backup_enabled}
                        onCheckedChange={(checked) => {
                            onUpdateMany(monthlyBackupToggleChanges(checked))
                        }}
                    />
                </div>
                <div className="flex justify-end py-3">
                    <Button variant="ghost" size="sm" onClick={() => setShowPeriodicDetails((value) => !value)}>
                        {isEnglish ? 'Details' : '詳細'}<ChevronRight className={`ml-1 h-4 w-4 transition-transform ${showPeriodicDetails ? 'rotate-90' : ''}`} />
                    </Button>
                </div>
                <div className={showPeriodicDetails ? "divide-y divide-slate-100" : "hidden"}>
                <div className="flex items-center justify-between py-5">
                    <div>
                        <Label htmlFor="monthly-backup-interval">{t('settings.data.monthlyInterval')}</Label>
                        <p className="mt-1 text-xs text-muted-foreground">{t('settings.data.monthlyIntervalDesc')}</p>
                    </div>
                    <select
                        id="monthly-backup-interval"
                        className="rounded-md border bg-white px-3 py-2 text-sm"
                        value={settings.monthly_backup_interval_days}
                        onChange={(event) => onUpdate('monthly_backup_interval_days', Number(event.target.value))}
                    >
                        <option value={30}>{isEnglish ? '30 days' : '30日'}</option>
                        <option value={60}>{isEnglish ? '60 days' : '60日'}</option>
                        <option value={90}>{isEnglish ? '90 days' : '90日'}</option>
                    </select>
                </div>
                <div className="py-5 text-sm text-slate-600">
                    <div className="font-medium text-slate-900">{isEnglish ? 'Destination' : '保存先'}</div>
                    <div className="mt-1 break-all font-mono text-xs">Documents\OreNoFusen_Backup\Monthly</div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-lg bg-slate-50 px-3 py-2">
                            <div className="text-xs text-slate-400">{isEnglish ? 'Last run' : '前回の実行'}</div>
                            <div className="mt-1 font-medium text-slate-800">
                                {settings.monthly_backup_record
                                    ? new Date(settings.monthly_backup_record.created_at).toLocaleString(isEnglish ? 'en-US' : 'ja-JP')
                                    : (isEnglish ? 'Not yet' : 'まだありません')}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-3 py-2">
                            <div className="text-xs text-slate-400">{isEnglish ? 'Next reminder' : '次回の確認予定'}</div>
                            <div className="mt-1 font-medium text-slate-800">
                                {settings.monthly_backup_next_prompt
                                    ? new Date(settings.monthly_backup_next_prompt).toLocaleString(isEnglish ? 'en-US' : 'ja-JP')
                                    : (isEnglish ? 'Not set' : '未設定')}
                            </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-3 py-2">
                            <div className="text-xs text-slate-400">{isEnglish ? 'Retention' : '保持数'}</div>
                            <div className="mt-1 font-medium text-slate-800">{isEnglish ? '1 generation' : '1世代'}</div>
                        </div>
                    </div>
                    <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            checked={settings.backup_include_trash}
                            onChange={(event) => onUpdate('backup_include_trash', event.target.checked)}
                        />
                        {t('settings.data.includeTrash')}
                    </label>
                </div>
                </div>
            </div>
            </div>

            {/* --- インポートセクション --- */}
            <div className="order-2 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between mb-4">
                    <div>
                        <h3 className="font-bold text-slate-800 flex items-center gap-2">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-950 text-xs font-bold text-white">2</span>{t('settings.data.import')}
                        </h3>
                        <p className="text-sm text-muted-foreground mt-1">{t('settings.data.importDesc')}</p>
                        <p className="mt-1 text-xs text-slate-500">{t('settings.data.importTagDesc')}</p>
                        <p className="mt-1 text-xs text-slate-500">{isEnglish ? 'Source' : '取り込み元'}: {importSourcePath || (isEnglish ? 'Not selected' : '未選択')}</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setShowImport((value) => !value)}>
                        {isEnglish ? 'Details' : '詳細'}<ChevronRight className={`ml-1 h-4 w-4 transition-transform ${showImport ? 'rotate-90' : ''}`} />
                    </Button>
                </div>

                <div className={showImport ? "flex flex-col gap-3" : "hidden"}>
                    <div className="flex gap-2">
                        <Input
                            readOnly
                            placeholder={t('settings.data.importPlaceholder')}
                            value={importSourcePath}
                            className="font-mono text-sm bg-white"
                        />
                        <Button variant="outline" onClick={async () => {
                            try {
                                const { invoke } = await import("@tauri-apps/api/core");
                                // 副作用のないフォルダ選択を使う
                                const path = await invoke<string | null>("fusen_pick_folder");
                                if (path) setImportSourcePath(path);
                            } catch (e) {
                                console.error("フォルダ選択失敗:", e);
                            }
                        }}>
                            <FolderOpen className="mr-2 h-4 w-4" /> {t('settings.data.browse')}
                        </Button>
                    </div>

                    <div className="flex justify-end">
                        <Button
                            disabled={!importSourcePath || isImporting}
                            onClick={async () => {
                                if (!importSourcePath) return;
                                setIsImporting(true);
                                try {
                                    const { invoke } = await import("@tauri-apps/api/core");
                                    const stats = await invoke<ImportStats>("fusen_import_from_folder", {
                                        sourcePath: importSourcePath,
                                        targetPath: settings.base_path
                                    });

                                    if (stats.imported_md + stats.imported_images > 0) trackLocalUsage('notes_import');
                                    let msg = isEnglish ? `Import complete!\n\n` : `インポート完了！\n\n`;
                                    msg += isEnglish ? `📝 Notes: ${stats.imported_md}\n` : `📝 ノート: ${stats.imported_md}件\n`;
                                    msg += isEnglish ? `🖼️ Images: ${stats.imported_images}\n` : `🖼️ 画像: ${stats.imported_images}件\n`;
                                    if (stats.errors.length > 0) {
                                        msg += isEnglish ? `⚠️ Errors: ${stats.errors.length}\n` : `⚠️ エラー: ${stats.errors.length}件\n`;
                                        console.error("Import Errors:", stats.errors);
                                    }

                                    alert(msg);

                                    // 付箋一覧を同期し、今回取り込んだ付箋をデスクトップへ表示し直す
                                    const { emit } = await import("@tauri-apps/api/event");
                                    await refreshImportedNotes(stats, emit);
                                } catch (e) {
                                    console.error("インポート失敗:", e);
                                    alert(isEnglish ? "Import failed. Check the source and data save location." : "インポートに失敗しました: " + String(e));
                                } finally {
                                    setIsImporting(false);
                                    setImportSourcePath("");
                                }
                            }}
                        >
                            {isImporting ? (
                                <><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div> {t('common.loading')}</>
                            ) : (
                                <><Reply className="mr-2 h-4 w-4" /> {t('settings.data.importButton')}</>
                            )}
                        </Button>
                    </div>
                </div>
            </div>

            <div className="order-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="font-bold text-slate-800 flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-950 text-xs font-bold text-white">4</span>{isEnglish ? 'Data Recovery' : 'データ復旧'}
                </h3>
                <p className="text-sm text-muted-foreground mt-1 mb-1">{isEnglish ? 'Use this when data is damaged or must be restored. A recovery copy is created without modifying the original backup, then becomes the new save location.' : 'いつ使う: データが壊れた、または元に戻したいとき。バックアップ原本を守りながら復旧コピーを作り、新しい保存先として切り替えます。'}</p>
                <p className="mb-4 text-xs text-slate-500">{isEnglish ? 'Default: restore from automatic backup' : '既定: 自動バックアップから復旧'}</p>
                <div className="space-y-3">
                    <div className="rounded-lg bg-slate-50 p-4">
                        <div className="text-sm font-semibold">{t('settings.data.recommendedMonthly')}</div>
                        {settings.monthly_backup_record ? (
                            <>
                                <div className="mt-1 break-all font-mono text-xs text-slate-600">{settings.monthly_backup_record.path}</div>
                                <div className="mt-1 text-xs text-slate-500">
                                    {new Date(settings.monthly_backup_record.created_at).toLocaleString()} · {settings.monthly_backup_record.file_count} files
                                </div>
                                <div className="mt-3 flex justify-end">
                                    <Button variant="outline" onClick={async () => {
                                        try {
                                            const recoveredPath = await invoke<string>('fusen_restore_backup', { backupPath: settings.monthly_backup_record?.path })
                                            alert(t('settings.data.restoreDone') + recoveredPath)
                                            const { exit } = await import('@tauri-apps/plugin-process')
                                            await exit(0)
                                        } catch (e) {
                                            alert(t('settings.data.restoreFailed') + String(e))
                                        }
                                    }}>
                                        <RefreshCw className="mr-2 h-4 w-4" /> {t('settings.data.restoreButton')}
                                    </Button>
                                </div>
                            </>
                        ) : (
                            <div className="mt-1 text-xs text-slate-500">{t('settings.data.noMonthlyBackup')}</div>
                        )}
                    </div>
                    {showOtherBackups && [0, 1].map((index) => {
                        const record = settings.backup_history?.[index]
                        return (
                            <div key={index} className="rounded-md border bg-white p-3">
                                <div className="text-sm font-semibold">
                                    {index === 0 ? t('settings.data.lastBackup') : t('settings.data.previousBackup')}
                                </div>
                                {record ? (
                                    <>
                                        <div className="mt-1 break-all font-mono text-xs text-slate-600">{record.path}</div>
                                        <div className="mt-1 text-xs text-slate-500">
                                            {new Date(record.created_at).toLocaleString()} · {record.file_count} files
                                        </div>
                                        <div className="mt-3 flex justify-end">
                                            <Button variant="outline" onClick={async () => {
                                                try {
                                                    const recoveredPath = await invoke<string>('fusen_restore_backup', { backupPath: record.path })
                                                    alert(t('settings.data.restoreDone') + recoveredPath)
                                                    const { exit } = await import('@tauri-apps/plugin-process')
                                                    await exit(0)
                                                } catch (e) {
                                                    alert(t('settings.data.restoreFailed') + String(e))
                                                }
                                            }}>
                                                <RefreshCw className="mr-2 h-4 w-4" /> {t('settings.data.restoreButton')}
                                            </Button>
                                        </div>
                                    </>
                                ) : (
                                    <div className="mt-1 text-xs text-slate-500">{t('settings.data.noBackup')}</div>
                                )}
                            </div>
                        )
                    })}
                    <div className="flex justify-end">
                        <Button variant="ghost" size="sm" onClick={() => setShowOtherBackups((value) => !value)}>
                            {isEnglish ? 'Details' : '詳細'}<ChevronRight className={`ml-1 h-4 w-4 transition-transform ${showOtherBackups ? 'rotate-90' : ''}`} />
                        </Button>
                    </div>
                </div>
            </div>

            {/* --- バックアップセクション --- */}
            <div className="order-4 -mt-8 rounded-xl rounded-t-none border border-t-0 border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between mb-4">
                    <div>
                        <h3 className="font-bold text-slate-800 flex items-center gap-2">
                            {isEnglish ? 'Manual Backup' : '手動バックアップ'}
                        </h3>
                        <p className="text-sm text-muted-foreground mt-1">{isEnglish ? 'Use this before major work or to keep a copy on an external drive. Current data is copied to the selected location.' : 'いつ使う: 大きな作業の前や外付けドライブへ保管したいとき。選んだ場所へ現在のデータをコピーします。'}</p>
                        <p className="mt-1 text-xs text-slate-500">{isEnglish ? 'Destination' : '保存先'}: {backupDestPath || (isEnglish ? 'Not selected' : '未選択')}</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setShowManualBackup((value) => !value)}>
                        {isEnglish ? 'Details' : '詳細'}<ChevronRight className={`ml-1 h-4 w-4 transition-transform ${showManualBackup ? 'rotate-90' : ''}`} />
                    </Button>
                </div>

                <div className={showManualBackup ? "flex flex-col gap-3" : "hidden"}>
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            checked={settings.backup_include_trash}
                            onChange={(event) => onUpdate('backup_include_trash', event.target.checked)}
                        />
                        {t('settings.data.includeTrash')}
                    </label>
                    <div className="flex gap-2">
                        <Input
                            readOnly
                            placeholder={t('settings.data.backupPlaceholder')}
                            value={backupDestPath}
                            className="font-mono text-sm bg-white"
                        />
                        <Button variant="outline" onClick={async () => {
                            try {
                                const { invoke } = await import("@tauri-apps/api/core");
                                const path = await invoke<string | null>("fusen_pick_folder");
                                if (path) setBackupDestPath(path);
                            } catch (e) {
                                console.error("フォルダ選択失敗:", e);
                            }
                        }}>
                            <FolderOpen className="mr-2 h-4 w-4" /> {t('settings.data.browse')}
                        </Button>
                    </div>

                    <div className="flex justify-end">
                        <Button
                            disabled={!backupDestPath || isBackingUp || !settings.base_path}
                            onClick={async () => {
                                if (!backupDestPath || !settings.base_path) return;
                                setIsBackingUp(true);
                                try {
                                    const { invoke } = await import("@tauri-apps/api/core");
                                    const count = await invoke<number>("fusen_backup", {
                                        sourcePath: settings.base_path,
                                        destPath: backupDestPath,
                                        includeTrash: settings.backup_include_trash,
                                    });
                                    if (count > 0) trackLocalUsage('manual_backup');
                                    alert(t('settings.data.backupDone') + count + (isEnglish ? '' : '件'));
                                } catch (e) {
                                    console.error("バックアップ失敗:", e);
                                    alert(isEnglish ? "Backup failed. Check the destination and available space." : "バックアップに失敗しました: " + String(e));
                                } finally {
                                    setIsBackingUp(false);
                                    setBackupDestPath("");
                                }
                            }}
                        >
                            {isBackingUp ? (
                                <><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div> {t('common.loading')}</>
                            ) : (
                                <><Database className="mr-2 h-4 w-4" /> {t('settings.data.backupButton')}</>
                            )}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    )
}

function AboutSection({ t, language }: { t: (key: any) => string; language: Language }) {
    const microsoftStoreUrl = 'https://apps.microsoft.com/detail/9N4MW0V2MVVG'
    const [version, setVersion] = React.useState<string>('...')
    const [distribution, setDistribution] = React.useState<'msix' | 'desktop'>('desktop')

    React.useEffect(() => {
        // Tauriのバージョン情報を取得
        import('@tauri-apps/api/app')
            .then(({ getVersion }) => getVersion())
            .then(v => setVersion(v))
            .catch(e => {
                console.error('Failed to get version:', e)
                setVersion('')
            })
    }, [])

    React.useEffect(() => {
        import('@tauri-apps/api/core')
            .then(({ invoke }) => invoke<string>('fusen_get_distribution_info'))
            .then(distributionInfo => {
                setDistribution(distributionInfo === 'msix' ? 'msix' : 'desktop')
            })
            .catch(e => {
                console.error('Failed to get distribution info:', e)
                setDistribution('desktop')
            })
    }, [])

    const edition = getDistributionEdition(distribution, version)
    const isMsix = edition === 'store'
    const isMigrationEdition = edition === 'migration'

    return (
        <div className="space-y-6">
            <div className="mb-8">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{t('settings.about.title')}</h2>
                <p className="text-gray-500 text-sm">{t('settings.about.description')}</p>
            </div>
            <Separator />

            {/* メインカード */}
            <div className="rounded-lg border bg-card text-card-foreground shadow-sm p-6">
                <div className="flex items-start space-x-4">
                    {/* 黄色いアイコン */}
                    <div className="h-16 w-16 overflow-hidden rounded-xl bg-slate-900 shadow-sm">
                        <img
                            src="/logo.png"
                            alt=""
                            aria-hidden="true"
                            className="h-full w-full object-cover"
                        />
                    </div>

                    {/* タイトルとバージョン */}
                    <div className="space-y-1">
                        <h3 className="font-bold text-xl leading-none">{t('settings.about.appName')}</h3>
                        <p className="text-sm text-muted-foreground">OreNoFusen</p>
                        <p className="text-xs text-muted-foreground pt-1">{t('settings.about.version')} {version}</p>
                        <p className="text-xs font-medium text-muted-foreground">
                            {isMsix
                                ? t('settings.about.editionStore')
                                : isMigrationEdition
                                    ? t('settings.about.editionMigration')
                                    : t('settings.about.editionDevelopment')}
                        </p>
                    </div>
                </div>

                <div className="mt-6 space-y-4">
                    <p className="text-sm text-muted-foreground leading-relaxed">
                        {t('settings.about.appDesc')}
                    </p>

                    <p className="text-sm text-muted-foreground leading-relaxed">
                        {isMsix
                            ? t('settings.about.storeNote')
                            : isMigrationEdition
                                ? t('settings.about.migrationNote')
                                : t('settings.about.developmentNote')}
                    </p>

                    <div className="space-y-2 pt-2">
                        {isMigrationEdition && (
                            <Button
                                variant="outline"
                                className="w-full justify-start h-12 text-base font-normal"
                                onClick={async () => {
                                    try {
                                        const { open } = await import('@tauri-apps/plugin-shell');
                                        await open(microsoftStoreUrl);
                                    } catch (e) {
                                        console.error('Failed to open link:', e);
                                    }
                                }}
                            >
                                <ExternalLink className="mr-3 h-5 w-5" />
                                {t('settings.about.openStore')}
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            className="w-full justify-start h-12 text-base font-normal"
                            onClick={async () => {
                                try {
                                    const { open } = await import('@tauri-apps/plugin-shell');
                                    await open('https://ore-no-fusen.vercel.app');
                                } catch (e) {
                                    console.error('Failed to open link:', e);
                                }
                            }}
                        >
                            <Globe className="mr-3 h-5 w-5" />
                            {t('settings.about.website')}
                        </Button>
                        <Button
                            variant="outline"
                            className="w-full justify-start h-12 text-base font-normal"
                            onClick={async () => {
                                try {
                                    const { open } = await import('@tauri-apps/plugin-shell');
                                    await open(microsoftStoreUrl);
                                } catch (e) {
                                    console.error('Failed to open link:', e);
                                }
                            }}
                        >
                            <Globe className="mr-3 h-5 w-5" />
                            Microsoft Store
                        </Button>
                    </div>
                </div>

                <div className="mt-8 text-center text-xs text-muted-foreground border-t pt-4">
                    {t('settings.about.copyright')}
                </div>
            </div>

            {/* 関連リンク */}
            <div className="rounded-lg border bg-card text-card-foreground shadow-sm p-6">
                <h3 className="text-base font-bold text-gray-900 mb-1">{t('settings.about.relatedLinks')}</h3>
                <p className="text-xs text-gray-500 mb-4">{t('settings.about.relatedLinksDesc')}</p>
                <div className="grid sm:grid-cols-2 gap-2">
                    {[
                        { key: 'settings.about.links.manga', url: publicGuideLinks(language).comic },
                        { key: 'settings.about.links.discussions', url: publicGuideLinks(language).contact },
                        { key: 'settings.about.links.releases', url: publicGuideLinks(language).updates },
                        { key: 'settings.about.links.docs', url: publicGuideLinks(language).manual },
                        { key: 'settings.about.links.privacy', url: publicGuideLinks(language).privacy },
                        { key: 'settings.about.links.terms', url: publicGuideLinks(language).terms },
                    ].map((link) => (
                        <button
                            key={link.key}
                            type="button"
                            onClick={async () => {
                                if (link.key === 'settings.about.links.privacy') trackLocalUsageOnce('privacy_view')
                                try {
                                    const { open } = await import('@tauri-apps/plugin-shell')
                                    await open(link.url)
                                } catch (e) {
                                    console.error('Failed to open link:', e)
                                    window.open(link.url, '_blank')
                                }
                            }}
                            className="rounded-md border border-slate-200 bg-white px-4 py-3 flex items-center gap-3 text-left hover:bg-slate-50 transition-colors"
                        >
                            <ExternalLink className="h-4 w-4 shrink-0 text-slate-500" />
                            <span className="flex-1 text-sm font-medium text-slate-900">{t(link.key)}</span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    )
}

/**
 * ステップ用ミニ絵: 付箋 + Ctrl+N キー / ピン留め / iPhoneへ送る
 * SVG ベースで lucide のアイコンと組み合わせる軽量な装飾。
 */
function StepIllustration({ kind }: { kind: 'write' | 'pin' | 'iphone' }) {
    if (kind === 'write') {
        return (
            <svg viewBox="0 0 120 80" className="h-16 w-24" aria-hidden="true">
                {/* 既存の付箋 */}
                <rect x="6" y="14" width="58" height="52" rx="2" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="1.5" />
                <line x1="14" y1="32" x2="50" y2="32" stroke="#92400E" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="14" y1="40" x2="44" y2="40" stroke="#92400E" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="14" y1="48" x2="48" y2="48" stroke="#92400E" strokeWidth="1.5" strokeLinecap="round" />
                {/* + ボタンと指差し矢印 */}
                <g>
                    <circle cx="58" cy="16" r="9" fill="#1F2937" />
                    <line x1="54" y1="16" x2="62" y2="16" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
                    <line x1="58" y1="12" x2="58" y2="20" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
                </g>
                {/* 新しく出てくる付箋（うっすら） */}
                <rect x="74" y="28" width="40" height="40" rx="2" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="1.5" opacity="0.55" transform="rotate(6 94 48)" />
                {/* 矢印 */}
                <path d="M68 22 Q 76 14 84 26" stroke="#16A34A" strokeWidth="2" fill="none" strokeLinecap="round" />
                <path d="M81 23 L 86 26 L 82 30" stroke="#16A34A" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        );
    }
    if (kind === 'pin') {
        return (
            <svg viewBox="0 0 120 80" className="h-16 w-24" aria-hidden="true">
                <rect x="14" y="22" width="60" height="40" rx="2" fill="#DBEAFE" stroke="#3B82F6" strokeWidth="1.5" transform="rotate(-3 44 42)" />
                <rect x="36" y="14" width="50" height="40" rx="2" fill="#FECACA" stroke="#EF4444" strokeWidth="1.5" transform="rotate(4 61 34)" />
                {/* 画鋲（ピン）の絵 */}
                <g transform="translate(86 6) rotate(20)">
                    <circle cx="6" cy="6" r="6" fill="#FBBF24" stroke="#92400E" strokeWidth="1.2" />
                    <circle cx="6" cy="6" r="2" fill="#92400E" />
                    <line x1="6" y1="11" x2="6" y2="22" stroke="#475569" strokeWidth="1.8" strokeLinecap="round" />
                </g>
                {/* 「最前面」マーク */}
                <text x="96" y="62" fontSize="8" fill="#475569" fontWeight="700">TOP</text>
            </svg>
        );
    }
    // iphone
    return (
        <svg viewBox="0 0 140 80" className="h-16 w-28" aria-hidden="true">
            <rect x="10" y="20" width="44" height="40" rx="2" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="1.5" transform="rotate(-3 32 40)" />
            <line x1="18" y1="34" x2="46" y2="32" stroke="#92400E" strokeWidth="1.5" strokeLinecap="round" />
            <line x1="18" y1="42" x2="42" y2="40" stroke="#92400E" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M62 40 L88 40 M82 34 L88 40 L82 46" stroke="#16A34A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <rect x="98" y="14" width="28" height="52" rx="6" fill="#1F2937" />
            <rect x="101" y="20" width="22" height="40" rx="2" fill="#F9FAFB" />
            <rect x="104" y="24" width="16" height="6" rx="1" fill="#FEF3C7" />
            <rect x="104" y="33" width="16" height="6" rx="1" fill="#BBF7D0" opacity="0.8" />
            <rect x="104" y="42" width="16" height="6" rx="1" fill="#DBEAFE" opacity="0.6" />
        </svg>
    );
}

function HelpSection({ t, newNoteTriggerLabel, launcherShortcutLabel, shortcutSettings, language }: { t: (key: any) => string; newNoteTriggerLabel: string; launcherShortcutLabel: string; shortcutSettings: AppSettings; language: Language }) {
    const isEnglish = language === 'en'
    const ui = getSettingsPageText(language);
    const guideUrl = publicGuideLinks(isEnglish ? 'en' : 'ja').manual;
    const withNewNoteTrigger = (value: string) => value.replace(/Ctrl\s*\+\s*N/g, newNoteTriggerLabel);
    const onboardingSteps = [
        {
            kind: 'write' as const,
            title: t('settings.help.onboarding.step1.title'),
            body: t('settings.help.onboarding.step1.body'),
            hint: withNewNoteTrigger(t('settings.help.onboarding.step1.hint')),
        },
        {
            kind: 'pin' as const,
            title: t('settings.help.onboarding.step2.title'),
            body: t('settings.help.onboarding.step2.body'),
            hint: t('settings.help.onboarding.step2.hint'),
        },
        {
            kind: 'iphone' as const,
            title: t('settings.help.onboarding.step3.title'),
            body: t('settings.help.onboarding.step3.body'),
            hint: t('settings.help.onboarding.step3.hint'),
        },
    ];

    const goals = [
        {
            icon: <Sparkles className="h-5 w-5" />,
            tone: 'amber' as const,
            label: t('settings.help.goals.write.label'),
            body: withNewNoteTrigger(t('settings.help.goals.write.body')),
        },
        {
            icon: <Pin className="h-5 w-5" />,
            tone: 'rose' as const,
            label: t('settings.help.goals.keep.label'),
            body: t('settings.help.goals.keep.body'),
        },
        {
            icon: <Smartphone className="h-5 w-5" />,
            tone: 'emerald' as const,
            label: t('settings.help.goals.iphone.label'),
            body: t('settings.help.goals.iphone.body'),
        },
        {
            icon: <Search className="h-5 w-5" />,
            tone: 'sky' as const,
            label: t('settings.help.goals.findLater.label'),
            body: t('settings.help.goals.findLater.body'),
        },
        {
            icon: <Type className="h-5 w-5" />,
            tone: 'sky' as const,
            label: isEnglish ? "Fold a note or part of its text" : "付箋や本文を折りたたむ",
            body: isEnglish ? "Click △ at the top-right to fold the whole note, and ▽ to expand it.\nTo fold part of the text in reading mode, hover over a heading or parent line and click ⌄ on its left. Click › to expand.\nIndent child lines with Tab and unindent with Shift+Tab. Folding is shared between reading and editing. Open a folded section before editing its hidden text." : "付箋全体：右上の「△」で小さくし、「▽」で元に戻します。\n本文の一部分：閲覧中に見出しや親の行へマウスを置き、左の「⌄」で配下を隠し、「›」で開きます。\n親子の行を作るには、編集時に子の行を Tab で字下げします。Shift+Tab で戻せます。表示中と編集中で開閉状態を共有します。隠れた内容を編集するには先に開きます。",
        },
        {
            icon: <ImageIcon className="h-5 w-5" />,
            tone: 'sky' as const,
            label: isEnglish ? "Add an image or screenshot" : "画像・スクリーンショットを貼る",
            body: isEnglish ? "1. Copy an image or capture an area with Shift+Win+S.\n2. Double-click the note body to edit, then press Ctrl+V.\n3. Click outside to save. To draw on the image, use the edit button at its top-left." : "① 画像をコピー、または Shift+Win+S で画面を切り取ります。\n② 本文をダブルクリックして編集し、Ctrl+V で貼ります。\n③ 外側をクリックして保存します。画像に書き込みたいときは、画像左上の編集ボタンを押します。",
        },
        {
            icon: <Inbox className="h-5 w-5" />,
            tone: 'sky' as const,
            label: isEnglish ? "Put notes away and bring them back" : "デスクトップを片付ける・付箋を戻す",
            body: isEnglish ? "Store in Launcher: register a note, then click Store in Quick Launcher. Return it from Stored in Launcher.\nPut Away by Tag: right-click the note → Put Away by Tag, or use its box button. Return it from the tray menu → Take Out Put-Away Notes. Select notes and confirm how many to take out.\nData Management import copies external Markdown or filed notes; it is separate from taking notes out." : "ランチャーへ格納：付箋を登録し、クイックランチャーの「格納」を押します。「格納した付箋」から取り出せます。\nタグフォルダへしまう：右クリック →「タグフォルダへしまう」、または右側の箱ボタン。戻すときはトレイを右クリック →「しまった付箋を取り出す」で選び、「○枚を取り出す」を押します。\nデータ管理のインポートは、外部のMarkdownやしまった付箋をコピーして取り込む別の操作です。",
        },
        {
            icon: <Sparkles className="h-5 w-5" />,
            tone: 'sky' as const,
            label: isEnglish ? "Reuse notes as Q&A, terms, or recipes" : "QA・用語・手順として残す",
            body: isEnglish ? "Right-click → Crystallize → choose Q&A, Term, or Recipe. Review the draft in the creation screen and save. Find it later in the corresponding Quick Launcher tab." : "右クリック →「結晶にする」→ QA・用語・手順から用途を選びます。作成画面の叩き台を確認して保存します。作ったものはクイックランチャーの「QA」「用語集」「手順」タブから探して開けます。",
        },
        {
            icon: <HardDrive className="h-5 w-5" />,
            tone: 'sky' as const,
            label: isEnglish ? "Back up my notes" : "付箋のバックアップを取る",
            body: isEnglish ? "Open Settings → Data Management → Backup. Create a manual backup, choose whether to include Trash, or set the automatic backup interval. Automatic backup asks for confirmation. To recover, choose Restore from this backup and follow the restart instructions." : "設定 →「データ管理」→「バックアップ」で手動バックアップを作れます。Trashを含めるか、自動バックアップの間隔も設定できます。自動バックアップは確認してから実行されます。復旧するときは「このバックアップから復旧」を選び、案内に沿ってアプリを起動し直します。",
        },
        {
            icon: <AlertCircle className="h-5 w-5" />,
            tone: 'slate' as const,
            label: t('settings.help.goals.trouble.label'),
            body: t('settings.help.goals.trouble.body'),
        },
    ];

    const contextRows = [
        ['settings.help.contextTable.openFolder.action', 'settings.help.contextTable.openFolder.when'],
        ['settings.help.contextTable.newNote.action', 'settings.help.contextTable.newNote.when'],
        ['settings.help.contextTable.duplicate.action', 'settings.help.contextTable.duplicate.when'],
        ['settings.help.contextTable.color.action', 'settings.help.contextTable.color.when'],
        ['settings.help.contextTable.opacity.action', 'settings.help.contextTable.opacity.when'],
        ['settings.help.contextTable.fontSize.action', 'settings.help.contextTable.fontSize.when'],
        ['settings.help.contextTable.tags.action', 'settings.help.contextTable.tags.when'],
        ['settings.help.contextTable.alarm.action', 'settings.help.contextTable.alarm.when'],
        ['settings.help.contextTable.iphone.action', 'settings.help.contextTable.iphone.when'],
        ['settings.help.contextTable.crystal.action', 'settings.help.contextTable.crystal.when'],
        ['settings.help.contextTable.archive.action', 'settings.help.contextTable.archive.when'],
        ['settings.help.contextTable.help.action', 'settings.help.contextTable.help.when'],
        ['settings.help.contextTable.conversation.action', 'settings.help.contextTable.conversation.when'],
        ['settings.help.contextTable.delete.action', 'settings.help.contextTable.delete.when'],
    ];
    const shortcutRows = [
        [newNoteTriggerLabel, t('settings.help.shortcutTable.newNote.action')],
        [launcherShortcutLabel, isEnglish ? 'Open or close Quick Launcher.' : 'クイックランチャーを開く／閉じる。'],
        ['Ctrl+F', isEnglish ? 'Search notes while a note is active.' : '付箋を選んで全文検索を開きます。'],
        [shortcutSettings.disabled_hotkeys?.includes('toggle_visibility') ? ui.hotkeys.disabled : formatShortcutLabel(shortcutSettings.shortcut_toggle_visibility || 'ctrl+shift+h'), isEnglish ? 'Hide all desktop notes; press again to show them.' : '付箋をまとめて隠します。もう一度押すと戻ります。'],
        [shortcutSettings.disabled_hotkeys?.includes('arrange') ? ui.hotkeys.disabled : formatShortcutLabel(shortcutSettings.shortcut_arrange || 'ctrl+shift+l'), isEnglish ? 'Arrange open notes by tag.' : '開いている付箋をタグごとに並べます。'],
        ['F2', isEnglish ? 'Edit the active note.' : '操作中の付箋を編集します。'],
        [t('settings.help.shortcutTable.delete.keys'), t('settings.help.shortcutTable.delete.action')],
        [t('settings.help.shortcutTable.capture.keys'), t('settings.help.shortcutTable.capture.action')],
        [t('settings.help.shortcutTable.paste.keys'), t('settings.help.shortcutTable.paste.action')],
        [t('settings.help.shortcutTable.save.keys'), t('settings.help.shortcutTable.save.action')],
        [shortcutSettings.disabled_editor_hotkeys?.includes('editor_bold') ? ui.hotkeys.disabled : formatShortcutLabel(shortcutSettings.shortcut_bold || 'ctrl+b'), isEnglish ? 'Make selected text bold. (while editing)' : '選んだ文字を太字にします。（編集中）'],
        [shortcutSettings.disabled_editor_hotkeys?.includes('editor_heading') ? ui.hotkeys.disabled : formatShortcutLabel(shortcutSettings.shortcut_heading || 'ctrl+h'), isEnglish ? 'Insert a heading. (while editing)' : '見出しを入れます。（編集中）'],
        [shortcutSettings.disabled_editor_hotkeys?.includes('editor_bullet_list') ? ui.hotkeys.disabled : formatShortcutLabel(shortcutSettings.shortcut_bullet_list || 'ctrl+l'), isEnglish ? 'Insert a bullet list. (while editing)' : '箇条書きを入れます。（編集中）'],
        [shortcutSettings.disabled_editor_hotkeys?.includes('editor_checkbox') ? ui.hotkeys.disabled : formatShortcutLabel(shortcutSettings.shortcut_checkbox || 'ctrl+shift+c'), isEnglish ? 'Insert a checkbox. (while editing)' : 'チェックボックスを入れます。（編集中）'],
        ['Tab / Shift+Tab', isEnglish ? 'Indent or unindent lines while editing.' : '編集中の行を字下げ／字下げ解除します。'],
    ];
    const troubleRows = [
        ['settings.help.troubleTable.iphone.issue', 'settings.help.troubleTable.iphone.check'],
        ['settings.help.troubleTable.photos.issue', 'settings.help.troubleTable.photos.check'],
        ['settings.help.troubleTable.drive.issue', 'settings.help.troubleTable.drive.check'],
        ['settings.help.troubleTable.deleted.issue', 'settings.help.troubleTable.deleted.check'],
    ];

    const goalToneStyle: Record<'amber' | 'rose' | 'emerald' | 'sky' | 'slate', { dot: string; iconBg: string; iconText: string; }> = {
        amber: { dot: 'bg-amber-400', iconBg: 'bg-amber-100', iconText: 'text-amber-700' },
        rose: { dot: 'bg-rose-400', iconBg: 'bg-rose-100', iconText: 'text-rose-700' },
        emerald: { dot: 'bg-emerald-400', iconBg: 'bg-emerald-100', iconText: 'text-emerald-700' },
        sky: { dot: 'bg-sky-400', iconBg: 'bg-sky-100', iconText: 'text-sky-700' },
        slate: { dot: 'bg-slate-400', iconBg: 'bg-slate-100', iconText: 'text-slate-700' },
    };

    return (
        <div className="space-y-8">
            <div className="mb-2">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{t('settings.help.title')}</h2>
                <p className="text-gray-500 text-sm">{t('settings.help.description')}</p>
            </div>
            <Separator />

            {/* ===== B案: 最初の5分（縦並びオンボーディング） ===== */}
            <SettingsItemCard number={1} title={t('settings.help.onboarding.title')} description={isEnglish ? 'Review the basic steps for getting started.' : '初めて使うときの基本操作を順番に確認します。'}>
            <section>
                <div className="mb-4">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">{t('settings.help.onboarding.title')}</span>
                    </div>
                    <p className="mt-1 text-base font-bold text-slate-900">{t('settings.help.onboarding.subtitle')}</p>
                </div>

                <ol className="space-y-3">
                    {onboardingSteps.map((step, index) => (
                        <li
                            key={step.title}
                            className="relative rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                        >
                            <div className="flex items-start gap-5">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
                                    {index + 1}
                                </span>
                                <div className="flex-1 min-w-0">
                                    <h3 className="text-lg font-bold text-slate-900">{step.title}</h3>
                                    <p className="mt-2 text-sm leading-7 text-slate-600">{step.body}</p>
                                    <p className="mt-2 text-xs text-slate-400">{step.hint}</p>
                                </div>
                                <div className="hidden sm:flex shrink-0 items-center justify-center">
                                    <StepIllustration kind={step.kind} />
                                </div>
                            </div>
                        </li>
                    ))}
                </ol>
            </section>
            </SettingsItemCard>

            {/* ===== A案: やりたいことから探す（アコーディオン） ===== */}
            <SettingsItemCard number={2} title={t('settings.help.goals.title')} description={isEnglish ? 'Choose a goal and review only the actions you need.' : '目的を選んで必要な操作だけ確認します。'}>
            <section>
                <div className="mb-4">
                    <span className="text-xs font-bold uppercase tracking-[0.2em] text-sky-700">{t('settings.help.goals.title')}</span>
                    <p className="mt-1 text-base font-bold text-slate-900">{t('settings.help.goals.subtitle')}</p>
                </div>

                <div className="space-y-2">
                    {goals.map((goal) => {
                        const tone = goalToneStyle[goal.tone];
                        return (
                            <details
                                key={goal.label}
                                className="group rounded-lg border border-slate-200 bg-white open:border-slate-300 open:shadow-sm transition-all"
                            >
                                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 hover:bg-slate-50/70 rounded-lg">
                                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${tone.iconBg} ${tone.iconText}`}>
                                        {goal.icon}
                                    </span>
                                    <span className="flex-1 text-sm font-bold text-slate-900">{goal.label}</span>
                                    <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-90" />
                                </summary>
                                <div className="px-4 pb-4 pt-1 pl-16">
                                    <p className="whitespace-pre-line text-sm leading-7 text-slate-600">{goal.body}</p>
                                </div>
                            </details>
                        );
                    })}
                </div>
            </section>
            </SettingsItemCard>

            <SettingsItemCard number={3} title={isEnglish ? 'Quick Launcher' : 'クイックランチャー'} description={isEnglish ? 'Keep useful notes close, store them, and take them out again.' : 'よく使う付箋を登録し、必要なときにしまう・取り出すことができます。'}>
                <p className="text-sm leading-6 text-slate-700">
                    {isEnglish ? 'Open it with ' : '開くキーは '}
                    <kbd className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-semibold">{launcherShortcutLabel}</kbd>
                    {isEnglish ? '. You can also right-click the tray icon or taskbar app icon and choose “Open Quick Launcher”. Change the key in Settings → Hotkeys → Quick Launcher Trigger.' : ' です。トレイアイコンやタスクバーのアプリアイコンを右クリック →「クイックランチャーを開く」でも開けます。キーは設定 → ホットキー → クイックランチャートリガーで変更できます。'}
                </p>
                <HelpTable
                    title={isEnglish ? 'Register, store, and take out' : '登録・格納・取り出しの手順'}
                    firstHeader={isEnglish ? 'Action' : 'やりたいこと'}
                    secondHeader={isEnglish ? 'How' : '操作'}
                    rows={isEnglish ? [
                        ['Register a note', 'Right-click the note → Register in Launcher. It appears under the Launcher tab. Registration keeps the note on your desktop.'],
                        ['Find and open', 'Select the Launcher tab. Search by title or content, or choose a tag. Click a row, or use ↑ / ↓ and Enter. QA, Terms, and Recipes have their own tabs.'],
                        ['Store a note', 'Click Store on the note’s row. The note leaves the desktop while its content and registration stay intact.'],
                        ['Take out a note', 'Under Stored in Launcher, click Take out or the note’s row. The note returns to the desktop.'],
                        ['Store a tag together', 'Select a user tag → Store tag in Launcher. All desktop notes with that tag are included, even unregistered notes and notes outside the current text search.'],
                        ['Remove registration', 'Right-click a row → Remove from Launcher. The note is not deleted. A stored note is taken out first.'],
                    ] : [
                        ['付箋を登録する', '付箋を右クリック →「ランチャーに登録」。「ランチャー」タブの登録一覧に追加されます。登録しただけでは付箋は隠れません。'],
                        ['探して開く', '「ランチャー」タブで名前・本文を検索したり、タグで絞り込めます。行をクリック、または ↑ / ↓ で選んで Enter。QA・用語集・手順はそれぞれのタブから開けます。'],
                        ['1枚しまう', '付箋の行の「格納」を押します。デスクトップから隠れますが、本文やランチャー登録は残ります。'],
                        ['取り出す', '「格納した付箋」で「取り出す」、または付箋の行をクリック。デスクトップへ戻ります。'],
                        ['タグごとしまう', 'ユーザータグを選ぶ →「このタグをまとめて格納」。ランチャー未登録の付箋や、文字検索で表示されていない付箋も含め、同じタグのデスクトップ付箋を格納します。'],
                        ['登録を解除する', '行を右クリック →「ランチャーの登録を解除」。付箋は削除されません。格納中なら先に取り出されます。'],
                    ]}
                />
                <p className="rounded-lg bg-sky-50 p-3 text-sm leading-6 text-sky-900">
                    {isEnglish ? 'Store in Launcher hides the note without moving its file. Put Away by Tag moves it to a tag folder or Archive; return those notes with Take Out Put-Away Notes.' : 'ランチャーの「格納」は、ファイルを移動せずに付箋を隠す操作です。従来の「タグフォルダへしまう」は保存場所を移す操作で、こちらはトレイを右クリック →「しまった付箋を取り出す」から戻します。'}
                </p>
            </SettingsItemCard>

            {/* ===== 既存の参照テーブル群（情報を求める人向けに残す） ===== */}
            <SettingsItemCard number={4} title={isEnglish ? 'References & Troubleshooting' : '一覧・トラブル解決'} description={isEnglish ? 'Review actions, shortcuts, and troubleshooting references.' : '操作一覧、ショートカット、困ったときの確認先です。'}>
            <HelpTable
                title={t('settings.help.contextTable.title')}
                firstHeader={t('settings.help.table.action')}
                secondHeader={t('settings.help.table.when')}
                rows={[
                    ...contextRows.map(([action, when]) => [t(action), t(when)]),
                    [t('menu.favoriteAdd'), isEnglish ? 'Register a shortcut in Quick Launcher. The note stays on the desktop.' : 'クイックランチャーに近道を登録します。付箋はデスクトップに残ります。'],
                    [isEnglish ? 'App Actions' : 'アプリ操作', isEnglish ? 'Search, Arrange by Tag, Undo Arrange, or Settings.' : '検索・タグで整列・整列を元に戻す・設定を開けます。'],
                ]}
            />

            <p className="text-sm leading-6 text-slate-600">{isEnglish ? 'The table shows your configured keys. Change note creation, Launcher, visibility, arrangement, and text formatting in Hotkeys. F2, Ctrl+F, and Ctrl+D apply while a note is active.' : '表には現在設定されているキーを表示しています。新規作成・ランチャー・表示切替・整列・文字の書式は「ホットキー」で変更できます。F2・Ctrl+F・Ctrl+Dは付箋を選んで使います。'}</p>
            <HelpTable
                title={t('settings.help.shortcutTable.title')}
                firstHeader={t('settings.help.table.keys')}
                secondHeader={t('settings.help.table.action')}
                rows={shortcutRows}
            />

            <HelpTable
                title={t('settings.help.troubleTable.title')}
                firstHeader={t('settings.help.table.issue')}
                secondHeader={t('settings.help.table.check')}
                rows={[
                    [isEnglish ? 'A note is no longer visible' : '付箋が見えなくなった', isEnglish ? 'Use the tray menu to show notes. If stored in Launcher, use Stored in Launcher → Take out. If filed in Archive or a tag folder, use the tray menu → Take Out Put-Away Notes.' : 'トレイのメニューで付箋を表示します。ランチャーへ格納したものは「格納した付箋」から取り出します。タグフォルダやArchiveへしまったものは、トレイの「しまった付箋を取り出す」で戻します。'],
                    ...troubleRows.map(([issue, check]) => [t(issue), t(check)]),
                ]}
                tone="amber"
            />

            <div className="rounded-lg border border-amber-200 bg-amber-50 p-5">
                <h3 className="font-bold text-amber-900">{t('settings.help.trouble.title')}</h3>
                <p className="mt-1 text-sm leading-6 text-amber-800">{t('settings.help.trouble.body')}</p>
            </div>

            {/* ===== 完全版ユーザーガイドへの導線（最下部・もっと詳しく見たい人向け） ===== */}
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h3 className="font-bold text-sky-900">{t('settings.help.fullGuide.title')}</h3>
                    <p className="mt-1 text-sm leading-6 text-sky-800">{t('settings.help.fullGuide.body')}</p>
                </div>
                <button
                    type="button"
                    onClick={async () => {
                        try {
                            const { open } = await import('@tauri-apps/plugin-shell');
                            await open(guideUrl);
                        } catch (e) {
                            console.error('[HelpSection] open user guide failed:', e);
                            window.open(guideUrl, '_blank');
                        }
                    }}
                    className="shrink-0 rounded-md bg-sky-700 px-4 py-2 text-sm font-bold text-white hover:bg-sky-800 transition-colors"
                >
                    {t('settings.help.fullGuide.link')}
                </button>
            </div>
            </SettingsItemCard>
        </div>
    )
}

// --- フィードバックセクション ---
function HelpTable({
    title,
    firstHeader,
    secondHeader,
    rows,
    tone = 'slate',
}: {
    title: string;
    firstHeader: string;
    secondHeader: string;
    rows: string[][];
    tone?: 'slate' | 'amber';
}) {
    const borderClass = tone === 'amber' ? 'border-amber-200' : 'border-slate-200';
    const headerClass = tone === 'amber' ? 'bg-amber-50 text-amber-950' : 'bg-slate-50 text-slate-900';

    return (
        <div className={`rounded-lg border ${borderClass} bg-white p-5`}>
            <h3 className="mb-4 text-base font-bold text-slate-900">{title}</h3>
            <div className={`overflow-hidden rounded-md border ${borderClass}`}>
                <table className="w-full table-fixed border-collapse text-sm">
                    <thead className={headerClass}>
                        <tr>
                            <th className="w-40 px-4 py-3 text-left font-bold">{firstHeader}</th>
                            <th className="px-4 py-3 text-left font-bold">{secondHeader}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(([first, second]) => (
                            <tr key={`${first}-${second}`} className="border-t border-slate-200">
                                <td className="break-words px-4 py-3 font-medium text-slate-900">{first}</td>
                                <td className="break-words px-4 py-3 leading-6 text-slate-600">{second}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}

function FeedbackSection({ t, language }: { t: (key: any) => string; language: Language }) {
    const [type, setType] = useState<'bug' | 'feature' | 'other'>('bug')
    const [content, setContent] = useState('')
    const [contact, setContact] = useState('')
    const [isSending, setIsSending] = useState(false)
    const [sent, setSent] = useState(false)
    const [includeSystemInfo, setIncludeSystemInfo] = useState(true)

    const handleSubmit = async () => {
        if (!content.trim()) {
            alert(t('settings.feedback.errorEmpty'))
            return
        }

        setIsSending(true)
        try {
            // システム情報の収集
            let systemInfo = "Unknown";
            let appVersion = "Unknown";

            if (includeSystemInfo) {
                try {
                    const { type, version, arch } = await import('@tauri-apps/plugin-os');
                    const { getVersion } = await import('@tauri-apps/api/app');

                    const osType = await type();
                    const osVer = await version();
                    const osArch = await arch();
                    appVersion = await getVersion();

                    systemInfo = `${osType} ${osVer} (${osArch})`;
                } catch (e) {
                    console.error("Failed to get system info", e);
                }
            }

            // Vercel上のAPIに送信 (CORS対応済み)

            // 環境に応じてAPIのエンドポイントを切り替え
            const apiUrl = `${await resolveFeedbackApiBaseUrl()}/conversation/messages`;
            const conversationIdentity = getOrCreateFeedbackConversationIdentity();
            await linkFeedbackMember(conversationIdentity);

            console.log(`Sending feedback to: ${apiUrl}`);

            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    type,
                    content,
                    contact,
                    systemInfo,
                    version: appVersion,
                    conversationId: conversationIdentity.conversationId,
                    secretToken: conversationIdentity.secretToken,
                }),
            });

            if (!response.ok) {
                throw new Error(`Server error: ${response.status}`);
            }

            const result = await response.json().catch(() => null);
            if (result?.conversationId && result?.secretToken) {
                saveFeedbackConversationIdentity({
                    conversationId: result.conversationId,
                    secretToken: result.secretToken,
                });
            }
            markFeedbackConversationActive()

            setSent(true)
            setContent('')
        } catch (e) {
            console.error('Feedback failed:', e)
            alert(t('settings.feedback.errorSend') + ": " + String(e))
        } finally {
            setIsSending(false)
        }
    }

    if (sent) {
        return (
            <div className="flex flex-col items-center justify-center p-10 space-y-4 text-center">
                <div className="h-16 w-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-4">
                    <Save className="h-8 w-8" />
                </div>
                <h3 className="text-2xl font-bold">{t('settings.feedback.successTitle')}</h3>
                <p className="text-muted-foreground">{t('settings.feedback.successDesc')}</p>
                <Button onClick={() => setSent(false)} variant="outline" className="mt-4">
                    {t('settings.feedback.sendAnother')}
                </Button>
            </div>
        )
    }

    return (
        <div className="space-y-6">
            <div className="mb-8">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{t('settings.feedback.title')}</h2>
                <p className="text-gray-500 text-sm">{t('settings.feedback.description')}</p>
            </div>
            <Separator />

            <div className="space-y-6 max-w-2xl">
                <SupportMemberNumber language={language} />
                {/* 種類選択 */}
                <div className="space-y-3">
                    <Label>{t('settings.feedback.typeLabel')}</Label>
                    <div className="flex gap-4">
                        <label className={`flex-1 border rounded-lg p-4 cursor-pointer transition-all hover:bg-slate-50 ${type === 'bug' ? 'ring-2 ring-primary border-transparent bg-slate-50' : ''}`}>
                            <input type="radio" name="type" className="hidden" checked={type === 'bug'} onChange={() => setType('bug')} />
                            <div className="font-bold flex items-center gap-2">🐛 {t('settings.feedback.typeBug')}</div>
                            <div className="text-xs text-muted-foreground mt-1">{t('settings.feedback.typeBugDesc')}</div>
                        </label>
                        <label className={`flex-1 border rounded-lg p-4 cursor-pointer transition-all hover:bg-slate-50 ${type === 'feature' ? 'ring-2 ring-primary border-transparent bg-slate-50' : ''}`}>
                            <input type="radio" name="type" className="hidden" checked={type === 'feature'} onChange={() => setType('feature')} />
                            <div className="font-bold flex items-center gap-2">💡 {t('settings.feedback.typeFeature')}</div>
                            <div className="text-xs text-muted-foreground mt-1">{t('settings.feedback.typeFeatureDesc')}</div>
                        </label>
                        <label className={`flex-1 border rounded-lg p-4 cursor-pointer transition-all hover:bg-slate-50 ${type === 'other' ? 'ring-2 ring-primary border-transparent bg-slate-50' : ''}`}>
                            <input type="radio" name="type" className="hidden" checked={type === 'other'} onChange={() => setType('other')} />
                            <div className="font-bold flex items-center gap-2">💬 {t('settings.feedback.typeOther')}</div>
                            <div className="text-xs text-muted-foreground mt-1">{t('settings.feedback.typeOtherDesc')}</div>
                        </label>
                    </div>
                </div>

                {/* 内容 */}
                <div className="space-y-2">
                    <Label>{t('settings.feedback.contentLabel')}</Label>
                    <textarea
                        className="flex min-h-[150px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                        placeholder={t('settings.feedback.contentPlaceholder')}
                        value={content}
                        onChange={(e) => setContent(e.target.value)}
                    />
                </div>

                {/* 連絡先 */}
                <div className="space-y-2">
                    <Label>{t('settings.feedback.contactLabel')} <span className="text-xs text-muted-foreground">({t('common.optional')})</span></Label>
                    <Input
                        placeholder="Discord ID / Email"
                        value={contact}
                        onChange={(e) => setContact(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">{t('settings.feedback.contactDesc')}</p>
                </div>

                {/* システム情報送信の同意 */}
                <div className="flex items-center space-x-2 pt-2">
                    <Switch id="sys-info" checked={includeSystemInfo} onCheckedChange={setIncludeSystemInfo} />
                    <Label htmlFor="sys-info" className="text-sm font-normal cursor-pointer">
                        {t('settings.feedback.systemInfoLabel')}
                    </Label>
                </div>

                {/* 送信ボタン */}
                <div className="pt-4 flex justify-end">
                    <Button
                        size="lg"
                        onClick={handleSubmit}
                        disabled={isSending || !content.trim()}
                        className="min-w-[150px]"
                    >
                        {isSending ? (
                            <><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div> {t('settings.feedback.sending')}</>
                        ) : (
                            <><div className="mr-2">📨</div> {t('settings.feedback.sendButton')}</>
                        )}
                    </Button>
                </div>
            </div>
        </div>
    )
}

type BoardMessage = {
    messageId: string;
    authorType: 'user' | 'developer';
    sentImageIds?: string[];
    replyImageIds?: string[];
    body: string;
    createdAt: string;
    readByUser: boolean;
};

function ConversationImage({ fileId, identity, isEnglish, sentByUser }: {
    fileId: string; identity: { conversationId: string; secretToken: string }; isEnglish: boolean; sentByUser: boolean
}) {
    const { conversationId, secretToken } = identity
    const [source, setSource] = useState<string | null>(null)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        const controller = new AbortController()
        let objectUrl: string | undefined
        setSource(null)
        setFailed(false)
        loadFeedbackConversationImage({ conversationId, secretToken }, fileId, controller.signal).then(blob => {
            if (controller.signal.aborted) return
            objectUrl = URL.createObjectURL(blob)
            setSource(objectUrl)
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => {
            controller.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [conversationId, secretToken, fileId])
    if (failed) return <p className={`text-xs ${sentByUser ? 'text-gray-300' : 'text-gray-500'}`}>{isEnglish ? 'Image unavailable' : '画像を表示できません'}</p>
    if (!source) return null
    const alt = sentByUser
        ? (isEnglish ? 'Image you sent' : '送信した画像')
        : (isEnglish ? 'Image from the developer' : '開発者からの画像')
    // The object URL is fetched with the recipient's conversation credentials.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={source} alt={alt} className="mt-2 max-h-80 max-w-full rounded object-contain" />
}

function ConversationMessageBubble({ message, isEnglish, identity, inThread = false }: {
    message: BoardMessage; isEnglish: boolean; identity: { conversationId: string; secretToken: string }; inThread?: boolean
}) {
    const reply = message.authorType === 'user' ? parseAnnouncementReply(message.body) : null
    const date = new Date(message.createdAt)
    return (
        <div data-conversation-message={message.messageId} className={`flex ${message.authorType === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[78%] rounded-lg border px-4 py-3 text-sm leading-6 ${message.authorType === 'user'
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-900 border-gray-200'}`}>
                <div className={`mb-1 text-xs font-bold ${message.authorType === 'user' ? 'text-gray-300' : 'text-gray-500'}`}>
                    {message.authorType === 'user' ? (isEnglish ? 'You' : 'ユーザー') : (isEnglish ? 'Developer' : 'アプリ開発者')}
                </div>
                {reply && <div className="mb-2 border-l-2 border-blue-300 pl-2 text-xs text-blue-100">
                    {inThread ? (isEnglish ? '↳ Reply to this letter' : '↳ このお便りへの返信') : `↳ お便り「${reply.title}」への返信`}
                </div>}
                <div className="whitespace-pre-wrap break-words">{reply ? reply.reply : message.body}</div>
                {(message.authorType === 'user' ? message.sentImageIds : message.replyImageIds)?.map(fileId =>
                    <ConversationImage key={fileId} fileId={fileId} identity={identity} isEnglish={isEnglish} sentByUser={message.authorType === 'user'} />
                )}
                {!Number.isNaN(date.getTime()) && <time className={`mt-1 block text-right text-xs ${message.authorType === 'user' ? 'text-gray-300' : 'text-gray-500'}`}>
                    {date.toLocaleString(isEnglish ? 'en-US' : 'ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </time>}
            </div>
        </div>
    )
}

function SelectedConversationImage({ file, onRemove }: { file: File; onRemove: () => void }) {
    const [url, setUrl] = useState<string | null>(null)
    useEffect(() => {
        const objectUrl = URL.createObjectURL(file)
        setUrl(objectUrl)
        return () => URL.revokeObjectURL(objectUrl)
    }, [file])
    return (
        <div className="flex items-center gap-3 rounded border px-3 py-2 text-xs">
            {url && <img src={url} alt="" className="h-14 w-14 shrink-0 rounded border object-cover" />}
            <span className="min-w-0 flex-1 truncate">{file.name} ({Math.ceil(file.size / 1024)} KB)</span>
            <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label="Remove image">
                <X className="h-4 w-4" />
            </Button>
        </div>
    )
}

function getFeedbackApiTargetLabel(apiBaseUrl: string): string {
    if (apiBaseUrl.includes('localhost') || apiBaseUrl.includes('127.0.0.1')) return 'local'
    if (apiBaseUrl.includes('git-develop')) return 'develop'
    if (apiBaseUrl.includes('ore-no-fusen.vercel.app')) return 'production'
    if (apiBaseUrl.includes('vercel.app')) return 'preview'
    return 'custom'
}

function DeveloperConversationSection({ language }: { language: Language }) {
    const isEnglish = language === 'en'
    const conversationIdentity = useMemo(() => getOrCreateFeedbackConversationIdentity(), [])
    const [feedbackApiBaseUrl, setFeedbackApiBaseUrl] = useState('')
    const feedbackApiTargetLabel = feedbackApiBaseUrl ? getFeedbackApiTargetLabel(feedbackApiBaseUrl) : (isEnglish ? 'Checking' : '確認中')
    const [messages, setMessages] = useState<BoardMessage[]>([])
    const [announcements, setAnnouncements] = useState<ReceivedAnnouncement[]>([])
    const [replyTarget, setReplyTarget] = useState<ReceivedAnnouncement | null>(null)
    const [replyDraft, setReplyDraft] = useState('')
    const [draft, setDraft] = useState('')
    const [selectedImages, setSelectedImages] = useState<File[]>([])
    const [loading, setLoading] = useState(false)
    const [sending, setSending] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [imageSendNotice, setImageSendNotice] = useState<string | null>(null)
    const [newDeveloperReply, setNewDeveloperReply] = useState(false)
    const timeline = useMemo(() => buildConversationTimeline(announcements, messages), [announcements, messages])
    const historyRef = useRef<HTMLDivElement>(null)
    const scrollToLatestRef = useRef(true)

    useEffect(() => {
        let cancelled = false
        void resolveFeedbackApiBaseUrl().then(url => { if (!cancelled) setFeedbackApiBaseUrl(url) }).catch(() => { if (!cancelled) setError('Feedback environment unavailable') })
        return () => { cancelled = true }
    }, [])

    useEffect(() => {
        const syncVisibility = () => setFeedbackConversationBoardOpen(document.visibilityState === 'visible')
        syncVisibility()
        document.addEventListener('visibilitychange', syncVisibility)
        const markHidden = () => setFeedbackConversationBoardOpen(false)
        window.addEventListener('pagehide', markHidden)
        window.addEventListener('pageshow', syncVisibility)
        return () => {
            document.removeEventListener('visibilitychange', syncVisibility)
            window.removeEventListener('pagehide', markHidden)
            window.removeEventListener('pageshow', syncVisibility)
            setFeedbackConversationBoardOpen(false)
        }
    }, [])

    useEffect(() => {
        if (loading || timeline.length === 0 || !scrollToLatestRef.current) return
        scrollToLatestRef.current = false
        requestAnimationFrame(() => {
            if (historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight
        })
    }, [loading, timeline])

    useEffect(() => {
        const history = historyRef.current
        if (!history || loading || typeof IntersectionObserver === 'undefined') return
        const observer = new IntersectionObserver(entries => {
            if (document.visibilityState !== 'visible') return
            for (const entry of entries) {
                const id = (entry.target as HTMLElement).dataset.announcementDisplayId
                if (entry.isIntersecting && id) {
                    invoke('member_mark_announcement_displayed', { id })
                        .then(() => observer.unobserve(entry.target))
                        .catch(() => { })
                }
            }
        }, { root: history })
        history.querySelectorAll('[data-announcement-display-id]').forEach(element => observer.observe(element))
        return () => observer.disconnect()
    }, [announcements, loading, timeline])

    const historyRevision = useRef<string | undefined>(undefined)
    const loadSequence = useRef(0)
    const loadMessages = useCallback(async (quiet = false, checkForChangesOnly = false): Promise<boolean> => {
        if (document.visibilityState !== 'visible') return false
        const sequence = ++loadSequence.current
        if (!quiet) {
            setLoading(true)
            setError(null)
            try {
                setAnnouncements(await invoke<ReceivedAnnouncement[]>('member_announcements'))
            } catch { /* ブラウザ版には会員のお便りがない。 */ }
        }
        try {
            const result = await checkFeedbackConversationMessages(
                conversationIdentity, checkForChangesOnly ? historyRevision.current : undefined,
            )
            if (sequence !== loadSequence.current || result?.unchanged) return true
            if (!result?.messages) return false
            const nextMessages = result.messages
            setMessages(nextMessages)

            const unreadDeveloperMessageIds = getUnreadDeveloperReplyIds(nextMessages)
            // Always recheck until an unread reply has been acknowledged.
            historyRevision.current = unreadDeveloperMessageIds.length > 0 ? undefined : result.revision

            if (unreadDeveloperMessageIds.length > 0) {
                scrollToLatestRef.current = true
                setNewDeveloperReply(true)
                setFeedbackConversationUnreadState(true)
                requestAnimationFrame(() => {
                    ackFeedbackConversationMessages(conversationIdentity, unreadDeveloperMessageIds)
                        .then((success) => {
                            if (success) {
                                setFeedbackConversationUnreadState(false)
                                setNewDeveloperReply(false)
                            }
                        })
                        .catch(() => { })
                })
            } else {
                setFeedbackConversationUnreadState(hasUnreadDeveloperReply(nextMessages))
            }
            return true
        } catch (e) {
            if (!quiet) setError(String(e))
            return false
        } finally {
            if (!quiet) setLoading(false)
        }
    }, [conversationIdentity])

    useEffect(() => {
        loadMessages()
    }, [loadMessages])

    useEffect(() => {
        const timer = window.setInterval(() => { void loadMessages(true, true) }, 60_000)
        return () => window.clearInterval(timer)
    }, [loadMessages])

    useEffect(() => {
        let dispose: (() => void) | undefined
        let cancelled = false
        void listen('fusen:announcements_updated', () => { void loadMessages() })
            .then((unlisten) => { if (cancelled) unlisten(); else dispose = unlisten })
            .catch(() => { })
        return () => { cancelled = true; dispose?.() }
    }, [loadMessages])

    const addImages = useCallback((incoming: File[]) => {
        const images = incoming.filter((file) => file.type.startsWith('image/'))
        if (images.length === 0) return
        setSelectedImages((current) => {
            const next = [...current, ...images]
            try {
                assertFeedbackImages(next)
                setError(null)
                return next
            } catch {
                setError(isEnglish
                    ? 'Attach up to 3 PNG, JPEG, or WebP images, each no larger than 5 MB.'
                    : 'PNG・JPEG・WebP画像を3枚まで、1枚5MB以下で添付してください。')
                return current
            }
        })
    }, [isEnglish])

    const sendMessage = async (target: ReceivedAnnouncement | null = null) => {
        const reply = (target ? replyDraft : draft).trim()
        if (!reply) return
        const content = target ? `${announcementReplyDraft(target)}${reply}` : reply

        setSending(true)
        setError(null)
        setImageSendNotice(null)
        const uploadedAttachmentIds: string[] = []
        let imageUploadFailed = false
        try {
            await linkFeedbackMember(conversationIdentity);
            const appVersion = await getFeedbackAppVersion()
            try {
                for (const file of target ? [] : selectedImages) {
                    uploadedAttachmentIds.push(await uploadFeedbackAttachment(conversationIdentity, file))
                }
            } catch {
                imageUploadFailed = true
                await Promise.all(uploadedAttachmentIds.map((fileId) =>
                    deleteFeedbackUploadedAttachment(conversationIdentity, fileId).catch(() => false)
                ))
                uploadedAttachmentIds.length = 0
            }
            const response = await fetch(`${await resolveFeedbackApiBaseUrl()}/conversation/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...conversationIdentity,
                    type: 'message',
                    content,
                    fileIds: uploadedAttachmentIds,
                    allowTextOnlyOnImageFailure: true,
                    contact: '',
                    systemInfo: 'User opened settings board',
                    version: appVersion,
                }),
            })
            if (!response.ok) throw new Error(`Server error: ${response.status}`)
            const result = await response.json().catch(() => null)
            if (result?.imagesOmitted === true) {
                imageUploadFailed = true
                await Promise.all(uploadedAttachmentIds.map((fileId) =>
                    deleteFeedbackUploadedAttachment(conversationIdentity, fileId).catch(() => false)
                ))
            }
            if (result?.conversationId && result?.secretToken) {
                saveFeedbackConversationIdentity({
                    conversationId: result.conversationId,
                    secretToken: result.secretToken,
                })
            }
            markFeedbackConversationActive()
            setDraft('')
            setReplyDraft('')
            setReplyTarget(null)
            if (!imageUploadFailed) setSelectedImages([])
            if (imageUploadFailed) setImageSendNotice(isEnglish
                ? 'Your message was sent, but the images could not be sent. The images remain selected so you can try again.'
                : '本文は送信しましたが、画像は送信できませんでした。画像は選択したまま残っています。')
            scrollToLatestRef.current = true
            setSending(false)
            const refreshed = await loadMessages(true)
            if (!refreshed) {
                setError(isEnglish
                    ? 'Your message was sent, but the conversation could not refresh. It will retry automatically.'
                    : 'メッセージは送信済みですが、会話履歴を更新できませんでした。自動更新で再試行します。')
            }
        } catch (e) {
            await Promise.all(uploadedAttachmentIds.map((fileId) =>
                deleteFeedbackUploadedAttachment(conversationIdentity, fileId).catch(() => false)
            ))
            setError(String(e))
        } finally {
            setSending(false)
        }
    }

    const deleteConversation = async () => {
        const confirmed = window.confirm(isEnglish
            ? 'Permanently delete this conversation and all messages? This cannot be undone.'
            : 'この会話とすべてのメッセージを完全に削除しますか？この操作は元に戻せません。')
        if (!confirmed) return

        setDeleting(true)
        setError(null)
        try {
            const deleted = await deleteFeedbackConversation(conversationIdentity)
            if (!deleted) throw new Error('Conversation deletion failed')
            clearFeedbackConversationIdentity()
            window.location.reload()
        } catch (e) {
            setError(String(e))
            setDeleting(false)
        }
    }

    return (
        <div className="max-w-4xl space-y-6">
            <div>
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{isEnglish ? 'Developer Messages' : '開発者とのやりとり'}</h2>
                <p className="text-gray-500 text-sm">{isEnglish ? 'Replies appear only here. They are never shown automatically as sticky notes.' : '返信はここにだけ表示されます。付箋として自動表示されることはありません。'}</p>
                <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                            {isEnglish ? 'Server' : '接続先'}: <span className="font-semibold text-slate-900">{feedbackApiTargetLabel}</span>
                        </span>
                        <span className="break-all">
                            {isEnglish ? 'Conversation ID' : '会話ID'}: <span className="font-mono text-slate-900">{conversationIdentity.conversationId}</span>
                        </span>
                    </div>
                    <div className="mt-1 break-all font-mono text-[11px] text-slate-500">{feedbackApiBaseUrl}</div>
                </div>
            </div>

            <SupportMemberNumber language={language} />

            <AnnouncementDeliveryStatus isEnglish={isEnglish} />

            {announcements.length > 0 && (
                <div role="status" className="rounded-xl border-2 border-blue-300 bg-blue-50 px-5 py-4 text-blue-950">
                    <div className="text-lg font-bold">✉️ 開発者からのお便りが{announcements.length}件届いています</div>
                    <p className="mt-1 text-sm">お便りごとに返信をまとめ、最近やりとりしたものを下に表示しています。</p>
                </div>
            )}

            <div className="border rounded-lg overflow-hidden bg-white">
                <div ref={historyRef} data-conversation-history className="min-h-[320px] max-h-[460px] overflow-y-auto p-5 space-y-4 bg-slate-50">
                    {loading && messages.length === 0 ? (
                        <div className="text-sm text-gray-500">{isEnglish ? 'Loading...' : '読み込み中...'}</div>
                    ) : messages.length === 0 && announcements.length === 0 ? (
                        <div className="rounded-md border border-dashed bg-white p-6 text-sm text-gray-500">
                            {isEnglish ? 'No messages yet. You can send one using the field below.' : 'まだやりとりはありません。下の入力欄からメッセージを送れます。'}
                        </div>
                    ) : (
                        timeline.map((item) => item.kind === 'announcement' ? (
                        <div key={item.key} data-announcement-display-id={item.announcement.id}>
                        <AnnouncementCard
                            announcement={item.announcement}
                            onReply={() => { setReplyTarget(item.announcement); setReplyDraft('') }}
                            replying={replyTarget?.id === item.announcement.id}
                            replyText={replyDraft}
                            onReplyTextChange={setReplyDraft}
                            onSend={() => void sendMessage(item.announcement)}
                            onCancel={() => { setReplyTarget(null); setReplyDraft('') }}
                            sending={sending}
                            error={Boolean(error)}
                        >
                            {item.replies.map((message) => <ConversationMessageBubble key={message.messageId} message={message} identity={conversationIdentity} isEnglish={isEnglish} inThread />)}
                        </AnnouncementCard>
                        </div>
                        ) : <ConversationMessageBubble key={item.key} message={item.message} identity={conversationIdentity} isEnglish={isEnglish} />)
                    )}
                </div>

                <div
                    className="border-t p-4 space-y-3"
                    onPaste={(event) => {
                        const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'))
                        if (images.length > 0) {
                            event.preventDefault()
                            addImages(images)
                        }
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                        event.preventDefault()
                        addImages(Array.from(event.dataTransfer.files))
                    }}
                >
                    {newDeveloperReply && (
                        <div role="status" className="rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-sm text-blue-950">
                            {isEnglish ? 'A new reply from the developer has arrived.' : '開発者から新しい返信が届きました。'}
                        </div>
                    )}
                    {imageSendNotice && (
                        <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{imageSendNotice}</div>
                    )}
                    {error && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {isEnglish ? 'Communication failed. Please wait and try again.' : '通信に失敗しました。時間をおいて再試行してください。'}
                        </div>
                    )}
                    {!replyTarget && <>
                    <textarea
                        className="flex min-h-[96px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        placeholder={isEnglish ? 'Write a message to the developer' : '開発者に伝えたいことを書いてください'}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                                event.preventDefault()
                                void sendMessage()
                            }
                        }}
                    />
                    <div className="space-y-2">
                        <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            disabled={sending || selectedImages.length >= 3}
                            onChange={(event) => {
                                addImages(Array.from(event.target.files ?? []))
                                event.target.value = ''
                            }}
                            aria-label={isEnglish ? 'Attach images' : '画像を添付'}
                        />
                        {selectedImages.map((file, index) => (
                            <SelectedConversationImage
                                key={`${file.name}-${file.lastModified}-${index}`}
                                file={file}
                                onRemove={() => setSelectedImages((files) => files.filter((_, itemIndex) => itemIndex !== index))}
                            />
                        ))}
                        <p className="text-xs text-slate-500">
                            {isEnglish ? 'Paste a screenshot with Ctrl+V or drop it here. Images are compressed before upload.' : '画面キャプチャーはCtrl+Vで貼り付けできます。画像は送信前に自動圧縮します。'}
                        </p>
                    </div>
                    </>}
                    <div className="flex flex-wrap justify-between gap-2 items-center">
                        <div className="flex gap-2">
                        <Button variant="outline" onClick={() => { void loadMessages() }} disabled={loading || sending || deleting}>
                            <RefreshCw className="mr-2 h-4 w-4" />
                            {isEnglish ? 'Refresh' : '更新'}
                        </Button>
                        <Button variant="destructive" onClick={deleteConversation} disabled={loading || sending || deleting}>
                            <Trash2 className="mr-2 h-4 w-4" />
                            {deleting ? (isEnglish ? 'Deleting...' : '削除中...') : (isEnglish ? 'Delete Conversation' : '会話を削除')}
                        </Button>
                        </div>
                        {!replyTarget && <Button onClick={() => void sendMessage()} disabled={sending || deleting || !draft.trim()}>
                            <Send className="mr-2 h-4 w-4" />
                            {sending ? (isEnglish ? 'Sending...' : '送信中...') : (isEnglish ? 'Send' : '送信')}
                        </Button>}
                    </div>
                </div>
            </div>
        </div>
    )
}

// --- 管理者ツール（Advanced） ---
type PcDeviceItem = {
    pcId: string;
    pcName: string;
    registeredAt: string;
    updatedAt: string;
    googleAccountEmail?: string;
};

function shortDeviceId(id?: string | null) {
    return id ? id.slice(-8) : 'unknown'
}

type PushDeviceItem = {
    device_id: string;
    endpoint: string;
    registered_at: string;
    device_name?: string;
    google_account_email?: string;
    google_account_name?: string;
};

type DriveQueueCounts = { to_iphone: number; from_iphone: number };

function AdvancedSection({ settings, t }: { settings: AppSettings; t: (key: any) => string }) {
    const isEnglish = settings.language === 'en'
    const [driveFolderLoading, setDriveFolderLoading] = useState(false)

    // 接続状態
    const [connLoading, setConnLoading] = useState(false)
    const [connError, setConnError] = useState<string | null>(null)
    const [pcs, setPcs] = useState<PcDeviceItem[] | null>(null)
    const [iphones, setIphones] = useState<PushDeviceItem[] | null>(null)
    const [queueCounts, setQueueCounts] = useState<DriveQueueCounts | null>(null)
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

    const [deletingId, setDeletingId] = useState<string | null>(null)

    // JSON ビューア
    const [jsonViewer, setJsonViewer] = useState<{
        titleKey: string;
        filename: string;
        fallback?: string;
    } | null>(null)
    const [jsonText, setJsonText] = useState<string>('')
    const [jsonLoading, setJsonLoading] = useState(false)
    const [jsonError, setJsonError] = useState<string | null>(null)
    const [jsonCopied, setJsonCopied] = useState(false)
    const [queueDeleting, setQueueDeleting] = useState<'to_iphone' | 'from_iphone' | null>(null)

    const [discordIngestSecret, setDiscordIngestSecret] = useState(() => getStoredDiscordIngestSecret())
    const [discordIngestTarget, setDiscordIngestTarget] = useState(() => getDiscordIngestTarget(typeof window === 'undefined' ? undefined : window.localStorage))
    const [shouldSaveDiscordIngestSecret, setShouldSaveDiscordIngestSecret] = useState(() => getStoredDiscordIngestSecret() !== '')
    const [autoDiscordIngest, setAutoDiscordIngest] = useState(() => getStoredDiscordIngestSecret() !== '' && typeof window !== 'undefined' && window.localStorage.getItem(DISCORD_AUTO_INGEST_STORAGE_KEY) === 'true')
    const [discordIngestLoading, setDiscordIngestLoading] = useState(false)
    const [discordIngestResult, setDiscordIngestResult] = useState<{
        ingested: number;
        rejected: Array<{ discordMessageId: string; reason: string }>;
    } | null>(null)
    const [discordIngestError, setDiscordIngestError] = useState<string | null>(null)
    const [feedbackUnreadCheckLoading, setFeedbackUnreadCheckLoading] = useState(false)
    const [feedbackUnreadCheckResult, setFeedbackUnreadCheckResult] = useState<{
        unreadCount: number;
        hasUnread: boolean;
    } | null>(null)
    const [feedbackUnreadCheckError, setFeedbackUnreadCheckError] = useState<string | null>(null)

    const openJsonViewer = (titleKey: string, filename: string, fallback?: string) => {
        setJsonViewer({ titleKey, filename, fallback })
    }

    const closeJsonViewer = () => {
        setJsonViewer(null)
        setJsonText('')
        setJsonError(null)
        setJsonCopied(false)
    }

    const loadJson = async () => {
        if (!jsonViewer) return
        setJsonLoading(true)
        setJsonError(null)
        setJsonCopied(false)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const text = await invoke<string>('fusen_read_drive_json', {
                filename: jsonViewer.filename,
                fallbackFilename: jsonViewer.fallback ?? null,
            })
            setJsonText(text)
        } catch (e) {
            console.error('[AdvancedSection] read drive json failed:', e)
            setJsonError(String(e))
        } finally {
            setJsonLoading(false)
        }
    }

    useEffect(() => {
        if (jsonViewer) loadJson()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jsonViewer])

    const copyJson = async () => {
        try {
            await navigator.clipboard.writeText(jsonText)
            setJsonCopied(true)
            setTimeout(() => setJsonCopied(false), 1500)
        } catch (e) {
            console.error('[AdvancedSection] copy json failed:', e)
        }
    }

    const deleteQueueJson = async (
        direction: 'to_iphone' | 'from_iphone',
        filename: string,
        fallback: string,
    ) => {
        const label = direction === 'from_iphone'
            ? (isEnglish ? 'queue waiting to be received on PC' : 'PCへの未受信キュー')
            : (isEnglish ? 'queue waiting to be sent to iPhone' : 'iPhoneへの未送信キュー')
        const ok = window.confirm(
            isEnglish
                ? `Delete the ${label}?\n\nSticky notes that have not arrived cannot be recovered. Review the contents before deleting.\n\nDelete it?`
                : `${label}を削除します。\n\nまだ届いていない付箋は復元できません。\n中身を確認してから削除することをおすすめします。\n\n削除しますか？`
        )
        if (!ok) return

        setQueueDeleting(direction)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            await invoke('fusen_delete_drive_queue_json', {
                filename,
                fallbackFilename: fallback,
            })
            await fetchConnectionStatus()
            if (jsonViewer?.filename === filename) {
                closeJsonViewer()
            }
        } catch (e) {
            console.error('[AdvancedSection] delete drive queue failed:', e)
            window.alert(isEnglish ? 'Deletion failed. Please try again.' : `削除に失敗しました: ${String(e)}`)
        } finally {
            setQueueDeleting(null)
        }
    }

    const jsonFiles: Array<{ titleKey: string; filename: string; fallback?: string }> = [
        { titleKey: 'settings.advanced.external.viewJson.pcDevices', filename: 'pc_devices.json' },
        { titleKey: 'settings.advanced.external.viewJson.pushDevices', filename: 'push_devices.json' },
        { titleKey: 'settings.advanced.external.viewJson.pushKeys', filename: 'push_keys.json' },
        { titleKey: 'settings.advanced.external.viewJson.notesToIphone', filename: 'notes_to_iphone.json', fallback: 'fusen_note.json' },
        { titleKey: 'settings.advanced.external.viewJson.notesFromIphone', filename: 'notes_from_iphone.json', fallback: 'fusen_from_iphone.json' },
    ]

    // Drive 一時ファイル（旧 iPhone 連携タブから移動）
    const [driveTempSummary, setDriveTempSummary] = useState<DriveTempCleanupSummary | null>(null)
    const [driveTempLoading, setDriveTempLoading] = useState(false)
    const [driveTempMessage, setDriveTempMessage] = useState<string | null>(null)
    const [selectedDriveTempFileIds, setSelectedDriveTempFileIds] = useState<string[]>([])

    // 診断情報（コピー用）
    const [diagText, setDiagText] = useState<string>('')
    const [diagLoading, setDiagLoading] = useState(false)
    const [diagCopied, setDiagCopied] = useState(false)

    const buildDiagnostics = async () => {
        setDiagLoading(true)
        trackLocalUsageOnce('diagnostics_open')
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const { getVersion } = await import('@tauri-apps/api/app')

            // アプリバージョン
            let appVersion = '?'
            try { appVersion = await getVersion() } catch { /* ignore */ }

            // OS / バージョン / アーキ
            let osType = '?'; let osVer = '?'; let osArch = '?'
            try {
                const os = await import('@tauri-apps/plugin-os')
                osType = await os.type()
                osVer = await os.version()
                osArch = await os.arch()
            } catch { /* ignore */ }

            // base_path 実在
            const basePath = settings.base_path || ''
            let baseExists: boolean | null = null
            if (basePath.trim() !== '') {
                try {
                    baseExists = await invoke<boolean>('fusen_path_exists', { path: basePath })
                } catch { baseExists = null }
            }

            // 付箋ファイル数（base_path から）
            let noteCount: number | null = null
            if (baseExists) {
                try {
                    const notes = await invoke<unknown[]>('fusen_list_notes', { folderPath: basePath })
                    noteCount = notes.length
                } catch { noteCount = null }
            }

            // Drive 接続（pcs/iphones/queueCounts は接続状態セクションで取得済みのものを使う）
            let driveEmail: string | null = null
            try {
                const account = await invoke<{ emailAddress?: string }>('fusen_get_google_account')
                driveEmail = account?.emailAddress ?? null
            } catch { driveEmail = null }

            const lines = isEnglish ? [
                '=== Ore No Fusen Diagnostics ===',
                `App: ${appVersion}`,
                `OS: ${osType} ${osVer} ${osArch}`,
                `Language: ${settings.language}`,
                `Data location: ${basePath || '(not set)'}`,
                `Data folder exists: ${baseExists === null ? '(not checked)' : baseExists ? 'yes' : 'no'}`,
                `Note files: ${noteCount === null ? '(unavailable)' : noteCount}`,
                `pc_id: ${settings.pc_id ?? '(not generated)'}`,
                'Settings file: %APPDATA%\\OreNoFusen\\settings.json',
                'Log folder: %LOCALAPPDATA%\\ore-no-fusen\\',
                `Drive connection: ${driveEmail ? `connected (${driveEmail})` : 'not connected'}`,
                `Registered PCs: ${pcs === null ? '(unavailable)' : pcs.length}`,
                `Registered iPhones / iPads: ${iphones === null ? '(unavailable)' : iphones.length}`,
                `Waiting to be sent to iPhone: ${queueCounts === null ? '(unavailable)' : queueCounts.to_iphone}`,
                `Waiting to be received on PC: ${queueCounts === null ? '(unavailable)' : queueCounts.from_iphone}`,
                `Retrieved at: ${new Date().toISOString()}`,
                '================================',
            ] : [
                '=== 俺の付箋 診断情報 ===',
                `アプリ: ${appVersion}`,
                `OS: ${osType} ${osVer} ${osArch}`,
                `言語: ${settings.language}`,
                `保存先: ${basePath || '(未設定)'}`,
                `保存先フォルダ実在: ${baseExists === null ? '(未確認)' : baseExists ? 'はい' : 'いいえ'}`,
                `付箋ファイル数: ${noteCount === null ? '(未取得)' : `${noteCount} 件`}`,
                `pc_id: ${settings.pc_id ?? '(未生成)'}`,
                '設定ファイル: %APPDATA%\\OreNoFusen\\settings.json',
                'ログフォルダ: %LOCALAPPDATA%\\ore-no-fusen\\',
                `Drive 接続: ${driveEmail ? `接続済み (${driveEmail})` : '未接続'}`,
                `登録 PC: ${pcs === null ? '(未取得)' : `${pcs.length} 台`}`,
                `登録 iPhone / iPad: ${iphones === null ? '(未取得)' : `${iphones.length} 台`}`,
                `iPhone への未送信: ${queueCounts === null ? '(未取得)' : `${queueCounts.to_iphone} 件`}`,
                `PC への未受信: ${queueCounts === null ? '(未取得)' : `${queueCounts.from_iphone} 件`}`,
                `取得時刻: ${new Date().toISOString()}`,
                '=========================',
            ]
            setDiagText(lines.join('\n'))
        } catch (e) {
            console.error('[AdvancedSection] build diagnostics failed:', e)
            setDiagText(isEnglish ? 'Failed to retrieve diagnostics. Please try again.' : `診断情報の取得に失敗しました: ${e}`)
        } finally {
            setDiagLoading(false)
        }
    }

    useEffect(() => {
        // 接続状態が取得されたら診断情報も自動で組み立てる
        if (!connLoading && pcs !== null && iphones !== null) {
            buildDiagnostics()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pcs, iphones, queueCounts, connLoading])

    const copyDiag = async () => {
        try {
            await navigator.clipboard.writeText(diagText)
            setDiagCopied(true)
            setTimeout(() => setDiagCopied(false), 1500)
        } catch (e) {
            console.error('[AdvancedSection] copy diag failed:', e)
        }
    }

    const loadDriveTempSummary = async () => {
        setDriveTempLoading(true)
        setDriveTempMessage(null)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const summary = await invoke<DriveTempCleanupSummary>('fusen_list_drive_temp_files')
            setDriveTempSummary(summary)
            setSelectedDriveTempFileIds((ids) => ids.filter((id) => summary.files?.some((file) => file.id === id && file.canDelete)))
        } catch (e) {
            setDriveTempMessage(isEnglish ? 'Failed to check temporary files. Please check the Drive connection.' : '一時ファイルの確認に失敗しました: ' + String(e))
        } finally {
            setDriveTempLoading(false)
        }
    }

    const toggleDriveTempSelection = (file: DriveTempFileView) => {
        if (!file.canDelete) return
        setSelectedDriveTempFileIds((ids) =>
            ids.includes(file.id)
                ? ids.filter((id) => id !== file.id)
                : [...ids, file.id]
        )
    }

    const cleanupSelectedDriveTempFiles = async () => {
        const selectedCount = selectedDriveTempFileIds.length
        if (selectedCount === 0) return
        if (!confirm(isEnglish ? `Delete ${selectedCount} selected Drive temporary files?\n\nSettings and queue files are not deleted. Make sure no transfer is in progress.\n\nDelete them?` : `選択したDrive一時ファイル ${selectedCount} 個を削除します。\n\n設定ファイルやキューは削除しません。送受信中ではないことを確認してください。\n\n削除しますか？`)) return
        setDriveTempLoading(true)
        setDriveTempMessage(null)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const summary = await invoke<DriveTempCleanupSummary>('fusen_cleanup_selected_drive_temp_files', {
                selectedFileIds: selectedDriveTempFileIds,
            })
            setDriveTempSummary(summary)
            setSelectedDriveTempFileIds([])
            setDriveTempMessage(isEnglish ? `Deleted selected temporary files: ${summary.deletedCount}${summary.failedCount ? ` / Failed: ${summary.failedCount}` : ''}` : `選択した一時ファイルを削除しました: ${summary.deletedCount} 個${summary.failedCount ? ` / 失敗 ${summary.failedCount} 個` : ''}`)
        } catch (e) {
            setDriveTempMessage(isEnglish ? 'Failed to delete the selected temporary files. Please try again.' : '選択した一時ファイルの削除に失敗しました: ' + String(e))
        } finally {
            setDriveTempLoading(false)
        }
    }

    const cleanupDriveTempFiles = async () => {
        if (!driveTempSummary || driveTempSummary.oldCount === 0) return
        if (!confirm(isEnglish ? `Delete ${driveTempSummary.oldCount} temporary files older than ${driveTempSummary.retentionDays} days?` : `${driveTempSummary.retentionDays}日以上前の一時ファイル ${driveTempSummary.oldCount} 個を削除します。よろしいですか？`)) return
        setDriveTempLoading(true)
        setDriveTempMessage(null)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const summary = await invoke<DriveTempCleanupSummary>('fusen_cleanup_drive_temp_files')
            setDriveTempSummary(summary)
            setSelectedDriveTempFileIds([])
            setDriveTempMessage(isEnglish ? `Deleted: ${summary.deletedCount}${summary.failedCount ? ` / Failed: ${summary.failedCount}` : ''}` : `削除しました: ${summary.deletedCount} 個${summary.failedCount ? ` / 失敗 ${summary.failedCount} 個` : ''}`)
        } catch (e) {
            setDriveTempMessage(isEnglish ? 'Failed to delete temporary files. Please try again.' : '一時ファイルの削除に失敗しました: ' + String(e))
        } finally {
            setDriveTempLoading(false)
        }
    }

    const deletePc = async (pcId: string, pcName: string) => {
        const confirmMsg = (t('settings.advanced.connection.deleteConfirm') as string).replace('{name}', pcName)
        if (!window.confirm(confirmMsg)) return
        setDeletingId(pcId)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            await invoke('fusen_delete_pc_device', { pcId })
            await fetchConnectionStatus()
        } catch (e) {
            console.error('[AdvancedSection] delete pc failed:', e)
            alert(`${t('settings.advanced.connection.deleteFailed')}: ${e}`)
        } finally {
            setDeletingId(null)
        }
    }

    const deleteIphone = async (deviceId: string, deviceName: string) => {
        const confirmMsg = (t('settings.advanced.connection.deleteConfirm') as string).replace('{name}', deviceName)
        if (!window.confirm(confirmMsg)) return
        setDeletingId(deviceId)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            await invoke('fusen_delete_push_device', { deviceId })
            await fetchConnectionStatus()
        } catch (e) {
            console.error('[AdvancedSection] delete iphone failed:', e)
            alert(`${t('settings.advanced.connection.deleteFailed')}: ${e}`)
        } finally {
            setDeletingId(null)
        }
    }

    const fetchConnectionStatus = async () => {
        setConnLoading(true)
        setConnError(null)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const [pcList, iphoneList, counts] = await Promise.all([
                invoke<PcDeviceItem[]>('fusen_list_pc_devices'),
                invoke<PushDeviceItem[]>('fusen_list_push_devices'),
                invoke<DriveQueueCounts>('fusen_get_drive_queue_counts'),
            ])
            setPcs(pcList)
            setIphones(iphoneList)
            setQueueCounts(counts)
            setLastUpdated(new Date())
        } catch (e) {
            console.error('[AdvancedSection] fetch connection failed:', e)
            setConnError(String(e))
        } finally {
            setConnLoading(false)
        }
    }

    useEffect(() => {
        fetchConnectionStatus()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const formatTime = (d: Date) => {
        const pad = (n: number) => n.toString().padStart(2, '0')
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    }
    const formatDate = (iso: string) => {
        try {
            const d = new Date(iso)
            if (isNaN(d.getTime())) return iso
            return formatTime(d)
        } catch {
            return iso
        }
    }
    const thisPcRegistered = !!settings.pc_id && !!pcs?.some((pc) => pc.pcId === settings.pc_id)
    const duplicatePcNames = useMemo(() => {
        const counts = new Map<string, number>()
        for (const pc of pcs ?? []) {
            const name = pc.pcName || String(t('settings.advanced.connection.unnamed'))
            counts.set(name, (counts.get(name) ?? 0) + 1)
        }
        return Array.from(counts.entries()).filter(([, count]) => count > 1)
    }, [pcs, t])

    const openFolder = async (path: string | null | undefined, fallbackCommand?: string) => {
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            if (fallbackCommand) {
                await invoke(fallbackCommand)
            } else if (path && path.trim() !== '') {
                await invoke('fusen_open_containing_folder', { path })
            }
        } catch (e) {
            console.error('[AdvancedSection] open folder failed:', e)
            alert(isEnglish ? 'Could not open the folder. Please check the data save location.' : `フォルダを開けませんでした: ${e}`)
        }
    }

    const openUrl = async (url: string) => {
        try {
            const { open } = await import('@tauri-apps/plugin-shell')
            await open(url)
        } catch (e) {
            console.error('[AdvancedSection] open url failed:', e)
            window.open(url, '_blank')
        }
    }

    const openDriveFolder = async (webSync = false) => {
        setDriveFolderLoading(true)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const folderId = await invoke<string>(webSync ? 'fusen_get_web_share_folder_id' : 'fusen_get_drive_folder_id')
            await openUrl(`https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`)
        } catch (e) {
            console.error('[AdvancedSection] open drive folder failed:', e)
            alert(t('settings.advanced.external.driveFolderUnavailable'))
        } finally {
            setDriveFolderLoading(false)
        }
    }

    const runDiscordIngest = async () => {
        const secret = discordIngestSecret.trim()
        if (!secret) {
            setDiscordIngestError(isEnglish ? 'Enter the ingest secret.' : 'ingest secret を入力してください。')
            setDiscordIngestResult(null)
            return
        }

        setDiscordIngestLoading(true)
        setDiscordIngestError(null)
        setDiscordIngestResult(null)
        try {
            const response = await fetch(`${getDiscordIngestApiBaseUrl()}/discord/ingest`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${secret}`,
                },
                 body: '{}',
            })
            const result = await response.json().catch(() => null) as {
                ingested?: number;
                rejected?: Array<{ discordMessageId: string; reason: string }>;
                error?: string;
            } | null
            if (!response.ok) {
                throw new Error(result?.error || `Server error: ${response.status}`)
            }
            setDiscordIngestResult({
                ingested: result?.ingested ?? 0,
                rejected: result?.rejected ?? [],
            })
        } catch (e) {
            setDiscordIngestError(String(e))
        } finally {
            setDiscordIngestLoading(false)
        }
    }

    const updateDiscordIngestSecret = (value: string) => {
        setDiscordIngestSecret(value)
        if (shouldSaveDiscordIngestSecret) {
            window.localStorage.setItem(DISCORD_INGEST_SECRET_STORAGE_KEY, value)
        }
        if (!value.trim()) {
            setAutoDiscordIngest(false)
            window.localStorage.removeItem(DISCORD_AUTO_INGEST_STORAGE_KEY)
        }
    }

    const updateShouldSaveDiscordIngestSecret = (checked: boolean) => {
        setShouldSaveDiscordIngestSecret(checked)
        if (checked) {
            window.localStorage.setItem(DISCORD_INGEST_SECRET_STORAGE_KEY, discordIngestSecret)
        } else {
            window.localStorage.removeItem(DISCORD_INGEST_SECRET_STORAGE_KEY)
            window.localStorage.removeItem(DISCORD_AUTO_INGEST_STORAGE_KEY)
            setAutoDiscordIngest(false)
        }
    }

    const runFeedbackUnreadCheck = async () => {
        const identity = getFeedbackConversationIdentity()
        if (!identity) {
            setFeedbackUnreadCheckError(isEnglish
                ? 'There is no conversation ID yet. Send a message from Developer Messages first.'
                : '会話IDがまだありません。先に「開発者とのやりとり」からメッセージを送信してください。')
            setFeedbackUnreadCheckResult(null)
            return
        }

        setFeedbackUnreadCheckLoading(true)
        setFeedbackUnreadCheckError(null)
        setFeedbackUnreadCheckResult(null)
        try {
            const messages = await pollFeedbackConversationMessages(identity)
            const unreadDeveloperMessageIds = getUnreadDeveloperReplyIds(messages)
            const hasUnread = hasUnreadDeveloperReply(messages)
            setFeedbackConversationUnreadState(hasUnread)
            setFeedbackUnreadCheckResult({
                unreadCount: unreadDeveloperMessageIds.length,
                hasUnread,
            })
        } catch (e) {
            setFeedbackUnreadCheckError(String(e))
        } finally {
            setFeedbackUnreadCheckLoading(false)
        }
    }

    const notesPath = settings.base_path ?? ''
    const hasNotesPath = notesPath.trim() !== ''

    return (
        <div className="space-y-8">
            <div className="mb-2">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{t('settings.advanced.title')}</h2>
                <p className="text-gray-500 text-sm">{t('settings.advanced.description')}</p>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 flex items-start gap-3">
                <AlertCircle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
                <p className="text-sm leading-6 text-amber-900">{t('settings.advanced.warning')}</p>
            </div>

            {/* 📁 データの場所 */}
            <SettingsItemCard number={1} title={t('settings.advanced.locations.title')} description={isEnglish ? 'Review the folders used for notes, settings, and logs.' : '付箋、設定、ログの保存フォルダを確認します。'}>
            <section>
                <div className="mb-4 flex items-center gap-2 text-slate-900">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                        <HardDrive className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold">{t('settings.advanced.locations.title')}</h3>
                </div>
                <div className="space-y-2">
                    {/* 付箋フォルダ */}
                    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">{t('settings.advanced.locations.notes')}</p>
                            <p className="text-xs text-slate-500 mt-0.5">{t('settings.advanced.locations.notesDesc')}</p>
                            <p className="text-xs text-slate-600 mt-1 font-mono break-all">
                                {hasNotesPath ? notesPath : t('settings.advanced.locations.notSet')}
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={!hasNotesPath}
                            onClick={() => openFolder(notesPath)}
                            className="shrink-0"
                        >
                            <FolderOpen className="h-4 w-4 mr-1.5" />
                            {t('settings.advanced.locations.open')}
                        </Button>
                    </div>
                    {/* 設定フォルダ */}
                    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">{t('settings.advanced.locations.settings')}</p>
                            <p className="text-xs text-slate-500 mt-0.5">{t('settings.advanced.locations.settingsDesc')}</p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openFolder(null, 'fusen_open_settings_folder')}
                            className="shrink-0"
                        >
                            <FolderOpen className="h-4 w-4 mr-1.5" />
                            {t('settings.advanced.locations.open')}
                        </Button>
                    </div>
                    {/* ログフォルダ */}
                    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">{t('settings.advanced.locations.logs')}</p>
                            <p className="text-xs text-slate-500 mt-0.5">{t('settings.advanced.locations.logsDesc')}</p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openFolder(null, 'fusen_open_log_folder')}
                            className="shrink-0"
                        >
                            <FolderOpen className="h-4 w-4 mr-1.5" />
                            {t('settings.advanced.locations.open')}
                        </Button>
                    </div>
                </div>
            </section>
            </SettingsItemCard>

            {/* ☁️ 外部サービス */}
            <SettingsItemCard number={2} title={t('settings.advanced.external.title')} description={isEnglish ? 'Review Google Drive and transferred data.' : 'Google Driveと送受信データを確認します。'}>
            <section>
                <div className="mb-4 flex items-center gap-2 text-slate-900">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                        <Cloud className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold">{t('settings.advanced.external.title')}</h3>
                </div>
                <div className="space-y-2">
                    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">{t('settings.advanced.external.driveFolder')}</p>
                            <p className="text-xs text-slate-500 mt-0.5">{t('settings.advanced.external.driveFolderDesc')}</p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={driveFolderLoading}
                            onClick={() => openDriveFolder()}
                            className="shrink-0"
                        >
                            <ExternalLink className="h-4 w-4 mr-1.5" />
                            {driveFolderLoading ? t('settings.advanced.external.opening') : t('settings.advanced.external.open')}
                        </Button>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">{t('settings.advanced.external.webFolder')}</p>
                            <p className="text-xs text-slate-500 mt-0.5">ore-no-fusen / web-share-temp</p>
                        </div>
                        <Button variant="outline" size="sm" disabled={driveFolderLoading} onClick={() => openDriveFolder(true)} className="shrink-0">
                            <ExternalLink className="h-4 w-4 mr-1.5" />
                            {driveFolderLoading ? t('settings.advanced.external.opening') : t('settings.advanced.external.open')}
                        </Button>
                    </div>
                </div>

                {/* JSON ビューア */}
                <div className="mt-4">
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">
                        {t('settings.advanced.external.viewJson.title')}
                    </p>
                    <div className="space-y-2">
                        {jsonFiles.map((f) => (
                            <div key={f.filename} className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 flex items-center gap-3">
                                <FileJson className="h-4 w-4 shrink-0 text-slate-500" />
                                <p className="flex-1 text-sm text-slate-700 min-w-0 truncate">{t(f.titleKey)}</p>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openJsonViewer(f.titleKey, f.filename, f.fallback)}
                                    className="shrink-0"
                                >
                                    {t('settings.advanced.external.viewJson.view')}
                                </Button>
                            </div>
                        ))}
                    </div>
                </div>
            </section>
            </SettingsItemCard>

            {/* JSON モーダル */}
            {jsonViewer && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
                    onClick={closeJsonViewer}
                >
                    <div
                        className="bg-white rounded-xl shadow-2xl max-w-3xl w-[90vw] max-h-[85vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* ヘッダ */}
                        <div className="flex items-center gap-3 px-5 py-3 border-b border-slate-200">
                            <FileJson className="h-5 w-5 text-slate-600" />
                            <h3 className="flex-1 text-sm font-bold text-slate-900 min-w-0 truncate">
                                {t(jsonViewer.titleKey)}
                            </h3>
                            <button
                                type="button"
                                onClick={closeJsonViewer}
                                aria-label={t('settings.advanced.external.viewJson.close')}
                                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* 本文 */}
                        <div className="flex-1 overflow-auto p-4 bg-slate-900">
                            {jsonLoading ? (
                                <p className="text-sm text-slate-400">{t('settings.advanced.external.viewJson.loading')}</p>
                            ) : jsonError ? (
                                <pre className="text-xs text-red-300 font-mono whitespace-pre-wrap break-all">{jsonError}</pre>
                            ) : (
                                <pre className="text-xs text-emerald-200 font-mono whitespace-pre-wrap break-all leading-6">{jsonText}</pre>
                            )}
                        </div>

                        {/* フッタ */}
                        <div className="flex items-center gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={loadJson}
                                disabled={jsonLoading}
                            >
                                <RefreshCw className={`h-4 w-4 mr-1.5 ${jsonLoading ? 'animate-spin' : ''}`} />
                                {t('settings.advanced.external.viewJson.refresh')}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={copyJson}
                                disabled={jsonLoading || !jsonText}
                            >
                                <Copy className="h-4 w-4 mr-1.5" />
                                {jsonCopied
                                    ? t('settings.advanced.external.viewJson.copied')
                                    : t('settings.advanced.external.viewJson.copy')}
                            </Button>
                            <div className="flex-1" />
                            <Button
                                variant="default"
                                size="sm"
                                onClick={closeJsonViewer}
                            >
                                {t('settings.advanced.external.viewJson.close')}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* 🩺 診断情報 */}
            <SettingsItemCard number={3} title={t('settings.advanced.diagnostics.title')} description={isEnglish ? 'Review information used for support and troubleshooting.' : '問い合わせや不具合調査に使う情報を確認します。'}>
            <section>
                <div className="mb-4 flex items-center gap-2 text-slate-900">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                        <Activity className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold flex-1">{t('settings.advanced.diagnostics.title')}</h3>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={buildDiagnostics}
                        disabled={diagLoading}
                    >
                        <RefreshCw className={`h-4 w-4 mr-1.5 ${diagLoading ? 'animate-spin' : ''}`} />
                        {diagLoading ? t('settings.advanced.diagnostics.loading') : t('settings.advanced.diagnostics.refresh')}
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={copyDiag}
                        disabled={diagLoading || !diagText}
                    >
                        <Copy className="h-4 w-4 mr-1.5" />
                        {diagCopied
                            ? t('settings.advanced.diagnostics.copied')
                            : t('settings.advanced.diagnostics.copy')}
                    </Button>
                </div>
                <p className="text-xs text-slate-500 mb-2">{t('settings.advanced.diagnostics.description')}</p>
                <pre className="rounded-lg border border-slate-200 bg-slate-900 text-emerald-200 p-4 text-xs font-mono whitespace-pre-wrap break-all leading-6 max-h-72 overflow-auto">
                    {diagLoading && !diagText ? t('settings.advanced.diagnostics.loading') : diagText}
                </pre>
            </section>
            </SettingsItemCard>

            {/* 🔄 接続状態 */}
            <SettingsItemCard number={4} title={t('settings.advanced.connection.title')} description={isEnglish ? 'Review PC, iPhone, and transfer queue status.' : 'PC、iPhone、送受信キューの状態を確認します。'}>
            <section>
                <div className="mb-4 flex items-center gap-2 text-slate-900">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                        <RefreshCw className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold flex-1">{t('settings.advanced.connection.title')}</h3>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={fetchConnectionStatus}
                        disabled={connLoading}
                    >
                        <RefreshCw className={`h-4 w-4 mr-1.5 ${connLoading ? 'animate-spin' : ''}`} />
                        {connLoading ? t('settings.advanced.connection.loading') : t('settings.advanced.connection.refresh')}
                    </Button>
                </div>

                {connError ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                        <p className="font-bold mb-1">{t('settings.advanced.connection.fetchError')}</p>
                        <p className="text-xs text-amber-800">{t('settings.advanced.connection.notConnected')}</p>
                        <p className="text-xs text-amber-700 mt-2 font-mono break-all">{connError}</p>
                    </div>
                ) : (
                    <>
                        {/* 送受信キュー */}
                        <div className="rounded-lg border border-slate-200 bg-white px-5 py-4 mb-4">
                            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">{t('settings.advanced.queue.title')}</p>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
                                    <div className="flex items-center gap-3 min-w-0">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
                                        <Send className="h-5 w-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs text-slate-500 truncate">{t('settings.advanced.queue.toIphone')}</p>
                                        <p className="text-2xl font-black text-slate-900 leading-tight">
                                            {queueCounts ? queueCounts.to_iphone : '—'}
                                            <span className="text-xs text-slate-500 font-normal ml-1">{t('settings.advanced.queue.unit')}</span>
                                        </p>
                                    </div>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => openJsonViewer('settings.advanced.external.viewJson.notesToIphone', 'notes_to_iphone.json', 'fusen_note.json')}
                                            disabled={connLoading}
                                        >
                                            <FileJson className="h-3.5 w-3.5 mr-1" />
                                            {isEnglish ? 'Contents' : '中身'}
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => deleteQueueJson('to_iphone', 'notes_to_iphone.json', 'fusen_note.json')}
                                            disabled={connLoading || queueDeleting !== null || !queueCounts || queueCounts.to_iphone === 0}
                                            className="text-red-600 hover:text-red-700"
                                        >
                                            <Trash2 className="h-3.5 w-3.5 mr-1" />
                                            {queueDeleting === 'to_iphone' ? (isEnglish ? 'Deleting' : '削除中') : (isEnglish ? 'Delete' : '削除')}
                                        </Button>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
                                    <div className="flex items-center gap-3 min-w-0">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-md bg-sky-50 text-sky-700">
                                        <Inbox className="h-5 w-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs text-slate-500 truncate">{t('settings.advanced.queue.fromIphone')}</p>
                                        <p className="text-2xl font-black text-slate-900 leading-tight">
                                            {queueCounts ? queueCounts.from_iphone : '—'}
                                            <span className="text-xs text-slate-500 font-normal ml-1">{t('settings.advanced.queue.unit')}</span>
                                        </p>
                                    </div>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => openJsonViewer('settings.advanced.external.viewJson.notesFromIphone', 'notes_from_iphone.json', 'fusen_from_iphone.json')}
                                            disabled={connLoading}
                                        >
                                            <FileJson className="h-3.5 w-3.5 mr-1" />
                                            {isEnglish ? 'Contents' : '中身'}
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => deleteQueueJson('from_iphone', 'notes_from_iphone.json', 'fusen_from_iphone.json')}
                                            disabled={connLoading || queueDeleting !== null || !queueCounts || queueCounts.from_iphone === 0}
                                            className="text-red-600 hover:text-red-700"
                                        >
                                            <Trash2 className="h-3.5 w-3.5 mr-1" />
                                            {queueDeleting === 'from_iphone' ? (isEnglish ? 'Deleting' : '削除中') : (isEnglish ? 'Delete' : '削除')}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {pcs && !thisPcRegistered && (
                            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                                <p className="font-bold">{isEnglish ? 'This PC is not registered in the Drive PC list' : 'このPCはDrive上のPC一覧に登録されていません'}</p>
                                <p className="mt-1 leading-relaxed">
                                    {isEnglish ? 'Notes sent from iPhone or the PWA may not reach this PC. Reconnect Drive on the PC from iPhone Sync.' : 'iPhone / PWA から送った付箋がこのPCに届かない場合があります。設定の「iPhone連携」でPC側のDriveを再接続してください。'}
                                </p>
                                <p className="mt-2 font-mono text-xs text-amber-800">{isEnglish ? 'This PC ID' : 'このPCのID'}: ...{shortDeviceId(settings.pc_id)}</p>
                            </div>
                        )}

                        {duplicatePcNames.length > 0 && (
                            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                                <p className="font-bold">{isEnglish ? 'Multiple PCs have the same name' : '同じ名前のPCが複数登録されています'}</p>
                                <p className="mt-1 leading-relaxed">
                                    {isEnglish ? 'Names alone can be ambiguous in the PWA. Check the end of the destination ID. Old registrations can be removed from the PC list below.' : 'PWAでは名前だけだと区別しづらいため、送信先のID末尾も確認してください。古い登録は下のPC一覧から削除できます。'}
                                </p>
                                <p className="mt-2 text-xs text-amber-800">
                                    {duplicatePcNames.map(([name, count]) => `${name} (${count}${isEnglish ? '' : '件'})`).join(' / ')}
                                </p>
                            </div>
                        )}

                        {/* PC 一覧 */}
                        <div className="rounded-lg border border-slate-200 bg-white px-5 py-4 mb-3">
                            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">
                                {(t('settings.advanced.connection.pcs') as string).replace('{count}', String(pcs?.length ?? 0))}
                            </p>
                            {pcs && pcs.length > 0 ? (
                                <ul className="space-y-2">
                                    {pcs.map((pc) => (
                                        <li key={pc.pcId} className={`flex items-start gap-3 rounded-md px-3 py-2.5 ${pc.pcId === settings.pc_id ? 'bg-emerald-50 ring-1 ring-emerald-200' : 'bg-slate-50'}`}>
                                            <Laptop className={`h-5 w-5 shrink-0 mt-0.5 ${pc.pcId === settings.pc_id ? 'text-emerald-700' : 'text-slate-600'}`} />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-bold text-slate-900 truncate flex items-center gap-2">
                                                    <span className="truncate">{pc.pcName || t('settings.advanced.connection.unnamed')}</span>
                                                    {pc.pcId === settings.pc_id && (
                                                        <span className="shrink-0 inline-flex items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wider">
                                                            {t('settings.advanced.connection.thisPc')}
                                                        </span>
                                                    )}
                                                </p>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                    {pc.googleAccountEmail ? `${pc.googleAccountEmail} ・ ` : ''}
                                                    {t('settings.advanced.connection.registeredAt')}: {formatDate(pc.registeredAt)}
                                                </p>
                                                <p className="text-[10px] text-slate-400 mt-0.5 font-mono break-all">
                                                    ID: {pc.pcId} / {isEnglish ? 'ending' : '末尾'} ...{shortDeviceId(pc.pcId)} / {isEnglish ? 'updated' : '更新'}: {formatDate(pc.updatedAt)}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => deletePc(pc.pcId, pc.pcName || t('settings.advanced.connection.unnamed'))}
                                                disabled={deletingId === pc.pcId}
                                                title={t('settings.advanced.connection.deleteTooltip')}
                                                aria-label={t('settings.advanced.connection.deleteTooltip')}
                                                className="shrink-0 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-sm text-slate-500 italic">{t('settings.advanced.connection.pcsEmpty')}</p>
                            )}
                        </div>

                        {/* iPhone 一覧 */}
                        <div className="rounded-lg border border-slate-200 bg-white px-5 py-4 mb-3">
                            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">
                                {(t('settings.advanced.connection.iphones') as string).replace('{count}', String(iphones?.length ?? 0))}
                            </p>
                            {iphones && iphones.length > 0 ? (
                                <ul className="space-y-2">
                                    {iphones.map((d) => (
                                        <li key={d.device_id} className="flex items-start gap-3 rounded-md bg-slate-50 px-3 py-2.5">
                                            <Smartphone className="h-5 w-5 shrink-0 text-slate-600 mt-0.5" />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-bold text-slate-900 truncate">{d.device_name || t('settings.advanced.connection.unnamed')}</p>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                    {d.google_account_email ? `${d.google_account_email}${d.google_account_name ? ` (${d.google_account_name})` : ''} ・ ` : ''}
                                                    {t('settings.advanced.connection.registeredAt')}: {formatDate(d.registered_at)}
                                                </p>
                                                <p className="text-[10px] text-slate-400 mt-0.5 font-mono break-all">
                                                    ID: {d.device_id}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => deleteIphone(d.device_id, d.device_name || t('settings.advanced.connection.unnamed'))}
                                                disabled={deletingId === d.device_id}
                                                title={t('settings.advanced.connection.deleteTooltip')}
                                                aria-label={t('settings.advanced.connection.deleteTooltip')}
                                                className="shrink-0 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-sm text-slate-500 italic">{t('settings.advanced.connection.iphonesEmpty')}</p>
                            )}
                        </div>

                        {lastUpdated && (
                            <p className="text-xs text-slate-400 text-right">
                                {t('settings.advanced.connection.lastUpdated')}: {formatTime(lastUpdated)}
                            </p>
                        )}
                    </>
                )}
            </section>
            </SettingsItemCard>

            {/* 🧹 Drive 一時ファイル */}
            <SettingsItemCard number={5} title={isEnglish ? 'Drive Temporary Files' : 'Drive一時ファイル'} description={isEnglish ? 'Review old temporary files left after transfers.' : '送受信後に残った古い一時ファイルを確認します。'}>
            <section>
                <div className="mb-4 flex items-center gap-2 text-slate-900">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                        <Trash2 className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold flex-1">{isEnglish ? 'Drive Temporary Files' : 'Drive 一時ファイル'}</h3>
                    <Button variant="outline" size="sm" onClick={loadDriveTempSummary} disabled={driveTempLoading}>
                        {driveTempLoading ? (isEnglish ? 'Checking...' : '確認中...') : (isEnglish ? 'Check' : '確認')}
                    </Button>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
                    <p className="text-xs text-slate-500">
                        {isEnglish ? 'Review and delete only temporary image and video files left in Drive after transfers. Settings and queue files are not touched.' : '送受信後に Drive に残った画像・動画の一時ファイルだけを確認・削除します。設定ファイルやキューは触りません。'}
                    </p>

                    {driveTempSummary && (
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="rounded-md border border-gray-100 bg-gray-50 px-4 py-3">
                                <div className="text-xs font-medium text-gray-500">{isEnglish ? 'Remaining temporary files' : '残っている一時ファイル'}</div>
                                <div className="mt-1 text-2xl font-bold text-gray-900">
                                    {driveTempSummary.totalCount}{isEnglish ? '' : ' 個'}
                                </div>
                                <div className="text-xs text-gray-400">{formatBytes(driveTempSummary.totalBytes)}</div>
                            </div>
                            <div className="rounded-md border border-gray-100 bg-gray-50 px-4 py-3">
                                <div className="text-xs font-medium text-gray-500">
                                    {isEnglish ? `Deletion candidates older than ${driveTempSummary.retentionDays} days` : `${driveTempSummary.retentionDays}日以上前の削除候補`}
                                </div>
                                <div className="mt-1 text-2xl font-bold text-gray-900">
                                    {driveTempSummary.oldCount}{isEnglish ? '' : ' 個'}
                                </div>
                                <div className="text-xs text-gray-400">
                                    {formatBytes(driveTempSummary.oldBytes)}
                                    {driveTempSummary.skippedReferencedCount > 0 && (isEnglish
                                        ? ` / ${driveTempSummary.skippedReferencedCount} in-use files protected`
                                        : ` / 使用中 ${driveTempSummary.skippedReferencedCount} 個は保護`)}
                                </div>
                            </div>
                        </div>
                    )}

                    {driveTempSummary && driveTempSummary.files.length > 0 && (
                        <div className="rounded-md border border-slate-200 bg-slate-50">
                            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
                                <div>
                                    <p className="text-sm font-bold text-slate-900">{isEnglish ? 'Select files to delete' : '削除するファイルを選択'}</p>
                                    <p className="text-xs text-slate-500">{isEnglish ? 'Images show thumbnails. Files currently in use are protected.' : '画像はサムネイルを表示します。使用中のファイルは保護されます。'}</p>
                                </div>
                                <p className="text-xs text-slate-500">
                                    {isEnglish ? 'Selected' : '選択中'}: {selectedDriveTempFileIds.length}{isEnglish ? '' : ' 個'}
                                </p>
                            </div>
                            <div className="max-h-80 overflow-y-auto divide-y divide-slate-200">
                                {driveTempSummary.files.map((file) => {
                                    const selected = selectedDriveTempFileIds.includes(file.id)
                                    return (
                                        <label
                                            key={file.id}
                                            className={`flex gap-3 px-3 py-3 ${file.canDelete ? 'cursor-pointer hover:bg-white' : 'bg-slate-100/60'}`}
                                        >
                                            <input
                                                type="checkbox"
                                                className="mt-5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500 disabled:cursor-not-allowed disabled:opacity-40"
                                                checked={selected}
                                                disabled={!file.canDelete || driveTempLoading}
                                                onChange={() => toggleDriveTempSelection(file)}
                                            />
                                            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-white">
                                                {file.previewDataUrl ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={file.previewDataUrl} alt="" className="h-full w-full object-cover" />
                                                ) : file.kind === 'video' ? (
                                                    <Video className="h-6 w-6 text-slate-400" />
                                                ) : file.kind === 'image' ? (
                                                    <ImageIcon className="h-6 w-6 text-slate-400" />
                                                ) : (
                                                    <FileText className="h-6 w-6 text-slate-400" />
                                                )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <p className="min-w-0 break-all text-sm font-semibold text-slate-900">{file.name}</p>
                                                    {file.isReferenced && (
                                                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">{isEnglish ? 'In use · Protected' : '使用中・保護'}</span>
                                                    )}
                                                    {file.isOld && (
                                                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-600">{isEnglish ? `Older than ${driveTempSummary.retentionDays} days` : `${driveTempSummary.retentionDays}日以上前`}</span>
                                                    )}
                                                </div>
                                                {file.previewText && (
                                                    <p className="mt-1 max-h-10 overflow-hidden text-xs text-slate-600">{file.previewText}</p>
                                                )}
                                                <p className="mt-1 text-xs text-slate-500">
                                                    {formatBytes(file.size ?? 0)} · {isEnglish ? 'Updated' : '更新'}: {formatDate(file.modifiedTime ?? '')}
                                                </p>
                                                {!file.canDelete && (
                                                    <p className="mt-1 text-xs text-amber-700">{isEnglish ? 'Not deleted because a transfer queue still references this file.' : 'notes_to_iphone / notes_from_iphone から参照されているため削除しません。'}</p>
                                                )}
                                            </div>
                                        </label>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {!driveTempSummary && !driveTempLoading && (
                        <p className="text-sm text-slate-400 italic">{isEnglish ? 'Click “Check” to retrieve temporary-file status.' : '「確認」を押すと一時ファイルの状況を取得します。'}</p>
                    )}

                    {driveTempSummary && (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-xs text-gray-400">
                                {isEnglish
                                    ? 'Targets only fusen_img_* and fusen_video_*. notes_* and push_* are kept.'
                                    : '対象: fusen_img_* / fusen_video_* のみ。notes_* と push_* は残します。'}
                            </p>
                            <div className="flex flex-wrap gap-2 sm:justify-end">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={cleanupSelectedDriveTempFiles}
                                    disabled={driveTempLoading || selectedDriveTempFileIds.length === 0}
                                    className="border-red-200 text-red-600 hover:bg-red-50"
                                >
                                    {isEnglish ? 'Delete Selected Temporary Files' : '選択した一時ファイルを削除'}
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={cleanupDriveTempFiles}
                                    disabled={driveTempLoading || driveTempSummary.oldCount === 0}
                                    className="border-red-200 text-red-600 hover:bg-red-50"
                                >
                                    {isEnglish ? 'Delete Old Temporary Files' : '古い一時ファイルを削除'}
                                </Button>
                            </div>
                        </div>
                    )}

                    {driveTempMessage && (
                        <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-gray-600">{driveTempMessage}</p>
                    )}
                </div>
            </section>
            </SettingsItemCard>

            {/* 開発者専用 */}
            <SettingsItemCard number={6} title={isEnglish ? 'Developer Only' : '開発者専用'} description={isEnglish ? 'Administrative functions for development and operations only.' : '開発・運用担当者だけが使う管理機能です。'}>
            <section className="border-t border-slate-200 pt-8">
                <div className="mb-4">
                    <p className="text-xs font-bold uppercase tracking-widest text-red-500">Developer Only</p>
                    <h3 className="mt-1 text-base font-bold text-slate-900">{isEnglish ? 'Developer Only' : '開発者専用'}</h3>
                    <p className="mt-1 text-xs text-slate-500">
                        {isEnglish
                            ? 'Use this area only when the app developer has administrative secrets for Vercel, Firebase, or Discord.'
                            : 'アプリ開発者がVercel/Firebase/Discordの管理用secretを持っている場合だけ使う領域です。'}
                    </p>
                </div>

                <div className="mb-4 flex items-center gap-2 text-slate-900">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-red-50 text-red-700">
                        <Inbox className="h-5 w-5" />
                    </div>
                    <h4 className="text-base font-bold">{isEnglish ? 'Import Discord Replies' : 'Discord返信取り込み'}</h4>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50/40 px-5 py-4 space-y-4">
                    <div>
                        <p className="text-sm font-bold text-slate-900">{isEnglish ? 'Deliver Discord replies to users' : 'Discordの返信をユーザーへ届ける'}</p>
                        <p className="text-xs text-slate-600 mt-1">
                            {isEnglish
                                ? 'Save the ingest secret on this PC and enable automatic import for replies to appear soon after you send them in Discord. The button also imports immediately.'
                                : 'このPCにingest secretを保存して自動取り込みを有効にすると、Discordで書いた返信がユーザーへ届きます。「取り込み実行」は今すぐ確認したいときに使います。'}
                        </p>
                    </div>
                    <div className="flex items-end gap-3">
                        <div className="flex-1 min-w-0">
                            <Label htmlFor="discord-ingest-target" className="text-xs font-bold text-slate-600">
                                {isEnglish ? 'Reply destination' : '返信の取り込み先'}
                            </Label>
                            <select
                                id="discord-ingest-target"
                                value={discordIngestTarget}
                                disabled={discordIngestLoading}
                                onChange={(e) => {
                                    const target = e.target.value as DiscordIngestTarget
                                    window.localStorage.removeItem(DISCORD_AUTO_INGEST_STORAGE_KEY)
                                    window.localStorage.removeItem(DISCORD_INGEST_SECRET_STORAGE_KEY)
                                    window.localStorage.setItem(DISCORD_INGEST_TARGET_STORAGE_KEY, target)
                                    setDiscordIngestTarget(target)
                                    setAutoDiscordIngest(false)
                                    setDiscordIngestSecret('')
                                    setShouldSaveDiscordIngestSecret(false)
                                    setDiscordIngestResult(null)
                                    setDiscordIngestError(null)
                                }}
                                className="mt-1 mb-2 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                            >
                                <option value="production">{isEnglish ? 'Production users' : '本番ユーザーへの返信'}</option>
                                <option value="development">{isEnglish ? 'Development testing' : '開発環境のテスト返信'}</option>
                            </select>
                            <p className="mb-3 text-xs text-slate-600">
                                {isEnglish ? 'Select the destination independently of this app version. Changing it clears the secret and disables automatic import; enter the secret for the selected destination.' : 'このアプリの版に関係なく選べます。切り替えるとsecretと自動取り込み設定を解除します。選んだ環境のsecretを入力してください。'}
                            </p>
                            <Label htmlFor="discord-ingest-secret" className="text-xs font-bold text-slate-600">
                                ingest secret
                            </Label>
                            <Input
                                id="discord-ingest-secret"
                                type="password"
                                value={discordIngestSecret}
                                onChange={(e) => updateDiscordIngestSecret(e.target.value)}
                                placeholder="FEEDBACK_CONVERSATION_INGEST_SECRET"
                                className="mt-1 bg-white"
                            />
                            <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                                <input
                                    type="checkbox"
                                    checked={shouldSaveDiscordIngestSecret}
                                    onChange={(e) => updateShouldSaveDiscordIngestSecret(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300"
                                />
                                {isEnglish ? 'Save the ingest secret on this PC' : 'このPCにingest secretを保存する'}
                            </label>
                            <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                                <input
                                    type="checkbox"
                                    checked={autoDiscordIngest}
                                    disabled={!shouldSaveDiscordIngestSecret || !discordIngestSecret.trim()}
                                    onChange={(e) => {
                                        setAutoDiscordIngest(e.target.checked)
                                        if (e.target.checked) window.localStorage.setItem(DISCORD_AUTO_INGEST_STORAGE_KEY, 'true')
                                        else window.localStorage.removeItem(DISCORD_AUTO_INGEST_STORAGE_KEY)
                                    }}
                                    className="h-4 w-4 rounded border-slate-300"
                                />
                                {isEnglish ? 'Import Discord replies automatically every minute while this PC app is running' : 'このPCのアプリが起動中はDiscord返信を約1分ごとに自動取り込みする'}
                            </label>
                        </div>
                        <Button
                            variant="outline"
                            onClick={runDiscordIngest}
                            disabled={discordIngestLoading}
                            className="shrink-0 bg-white"
                        >
                            <RefreshCw className={`h-4 w-4 mr-1.5 ${discordIngestLoading ? 'animate-spin' : ''}`} />
                            {discordIngestLoading
                                ? (isEnglish ? 'Importing...' : '取り込み中')
                                : (isEnglish ? 'Run Import' : '取り込み実行')}
                        </Button>
                    </div>
                    {discordIngestError && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {discordIngestError}
                        </div>
                    )}
                    {discordIngestResult && (
                        <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                            <p className="font-bold text-slate-900">
                                {isEnglish ? `Imported: ${discordIngestResult.ingested}` : `取り込み: ${discordIngestResult.ingested} 件`}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                                {isEnglish ? `Rejected: ${discordIngestResult.rejected.length}` : `rejected: ${discordIngestResult.rejected.length} 件`}
                            </p>
                            {discordIngestResult.rejected.length > 0 && (
                                <pre className="mt-2 max-h-32 overflow-auto rounded bg-slate-50 p-2 text-xs font-mono text-slate-600">
                                    {JSON.stringify(discordIngestResult.rejected.slice(0, 10), null, 2)}
                                </pre>
                            )}
                        </div>
                    )}
                </div>

                <div className="mt-6 mb-4 flex items-center gap-2 text-slate-900">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-red-50 text-red-700">
                        <RefreshCw className="h-5 w-5" />
                    </div>
                    <h4 className="text-base font-bold">{isEnglish ? 'Check Unread Developer Replies' : '開発者返信の未読チェック'}</h4>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50/40 px-5 py-4 space-y-4">
                    <div>
                        <p className="text-sm font-bold text-slate-900">{isEnglish ? 'Manual Unread Check' : '手動未読チェック'}</p>
                        <p className="text-xs text-slate-600 mt-1">
                            {isEnglish
                                ? 'Check replies using this PC’s conversation ID and update only the new-reply indicator used by the context menu. This does not mark replies as read.'
                                : '現在のPCの会話IDで返信を確認し、右クリックメニュー用の新着状態だけを更新します。ここでは既読化しません。'}
                        </p>
                    </div>
                    <div>
                        <Button
                            variant="outline"
                            onClick={runFeedbackUnreadCheck}
                            disabled={feedbackUnreadCheckLoading}
                            className="bg-white"
                        >
                            <RefreshCw className={`h-4 w-4 mr-1.5 ${feedbackUnreadCheckLoading ? 'animate-spin' : ''}`} />
                            {feedbackUnreadCheckLoading
                                ? (isEnglish ? 'Checking...' : '確認中')
                                : (isEnglish ? 'Check Unread Replies' : '未読チェック実行')}
                        </Button>
                    </div>
                    {feedbackUnreadCheckError && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {feedbackUnreadCheckError}
                        </div>
                    )}
                    {feedbackUnreadCheckResult && (
                        <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                            <p className="font-bold text-slate-900">
                                {isEnglish
                                    ? `Unread replies: ${feedbackUnreadCheckResult.unreadCount}`
                                    : `未読返信: ${feedbackUnreadCheckResult.unreadCount} 件`}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                                {isEnglish
                                    ? `Context-menu indicator: ${feedbackUnreadCheckResult.hasUnread ? 'New reply' : 'No new replies'}`
                                    : `右クリック表示: ${feedbackUnreadCheckResult.hasUnread ? '新着あり' : '新着なし'}`}
                            </p>
                        </div>
                    )}
                </div>
            </section>
            </SettingsItemCard>

        </div>
    )
}

// --- デバイス管理 ---
type PushDevice = {
    device_id: string;
    endpoint: string;
    registered_at: string;
    device_name?: string;
    google_account_email?: string;
    google_account_name?: string;
    google_account_photo?: string;
}

type GoogleAccount = {
    emailAddress?: string;
    displayName?: string;
    photoLink?: string;
}

type DriveTempCleanupSummary = {
    totalCount: number;
    oldCount: number;
    deletableCount: number;
    totalBytes: number;
    oldBytes: number;
    deletableBytes: number;
    deletedCount: number;
    failedCount: number;
    skippedReferencedCount: number;
    retentionDays: number;
    files: DriveTempFileView[];
}

type DriveTempFileView = {
    id: string;
    name: string;
    modifiedTime?: string | null;
    size?: number | null;
    kind: 'image' | 'video' | 'unknown' | string;
    isOld: boolean;
    isReferenced: boolean;
    canDelete: boolean;
    previewDataUrl?: string | null;
    previewText?: string | null;
}

type IphoneConnectionDiagnostic = {
    status: 'ok' | 'warning' | 'error' | string;
    summary: string;
    action?: string | null;
    deviceCount: number;
    details: string[];
}

function endpointLabel(endpoint: string): string {
    if (endpoint.includes('web.push.apple.com')) return 'Apple (Safari)'
    if (endpoint.includes('fcm.googleapis.com') || endpoint.includes('fcm.google.com') || endpoint.includes('push.googleapis.com')) return 'Google (Chrome)'
    return 'Other'
}

function formatDate(iso: string, isEnglish = false): string {
    if (!iso) return isEnglish ? 'Unknown' : '不明'
    try {
        return new Date(iso).toLocaleString(isEnglish ? 'en-US' : 'ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    } catch {
        return iso
    }
}

// --- iPhone連携セクション ---
function formatBytes(bytes: number): string {
    if (!bytes) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB']
    let value = bytes
    let unit = 0
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024
        unit += 1
    }
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

const PWA_URL = 'https://ore-no-fusen.vercel.app/viewer'

function QrCodeCanvas({ url }: { url: string }) {
    const canvasRef = React.useRef<HTMLCanvasElement>(null)

    React.useEffect(() => {
        if (!canvasRef.current) return
        import('qrcode').then((QRCode) => {
            QRCode.toCanvas(canvasRef.current!, url, {
                width: 120,
                margin: 2,
                color: { dark: '#1a1a1a', light: '#ffffff' },
            })
        }).catch(console.error)
    }, [url])

    return (
        <canvas
            ref={canvasRef}
            className="rounded-lg border border-gray-200 shadow-sm"
            style={{ width: 120, height: 120 }}
        />
    )
}

function IphoneSection({ settings, onUpdate, t, iphoneDriveDisconnected }: SectionProps & {
  t: (key: any) => string;
  iphoneDriveDisconnected: boolean;
}) {
    const isEnglish = settings.language === 'en'
    const [status, setStatus] = useState<'loading' | 'connected' | 'disconnected'>('loading')
    const [isConnecting, setIsConnecting] = useState(false)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)
    const [devices, setDevices] = useState<PushDevice[] | null>(null)
    const [devicesLoading, setDevicesLoading] = useState(false)
    const [deletingId, setDeletingId] = useState<string | null>(null)
    const [pcAccount, setPcAccount] = useState<GoogleAccount | null>(null)
    const [diagnostic, setDiagnostic] = useState<IphoneConnectionDiagnostic | null>(null)
    const [diagnosticLoading, setDiagnosticLoading] = useState(false)
    const [diagnosticError, setDiagnosticError] = useState<string | null>(null)

    const loadPcAccount = async () => {
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const account = await invoke<GoogleAccount>('fusen_get_google_account')
            setPcAccount(account)
            return account
        } catch (e) {
            console.error('[google-account]', e)
            setPcAccount(null)
            return null
        }
    }

    const loadDevices = async () => {
        setDevicesLoading(true)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const list = await invoke<PushDevice[]>('fusen_list_push_devices')
            setDevices(list)
        } catch (e) {
            console.error('[devices]', e)
            setDevices([])
        } finally {
            setDevicesLoading(false)
        }
    }

    useEffect(() => {
        const check = async () => {
            try {
                const { invoke } = await import('@tauri-apps/api/core')
                const account = await loadPcAccount()
                if (!account?.emailAddress) {
                    setStatus('disconnected')
                    setDevices([])
                    return
                }
                setStatus('connected')
                await invoke('fusen_ensure_push_keys')
                await loadDevices()
            } catch {
                setStatus('disconnected')
                setPcAccount(null)
                setDevices([])
            }
        }
        check()
    }, [])

    const handleConnect = async () => {
        setIsConnecting(true)
        setErrorMsg(null)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            await invoke('fusen_oauth_connect')
            await invoke('fusen_ensure_push_keys')
            const account = await loadPcAccount()
            if (!account?.emailAddress) throw new Error(isEnglish ? 'Could not retrieve Google account information' : 'Googleアカウント情報を取得できませんでした')
            await loadDevices()
            setStatus('connected')
        } catch (e: unknown) {
            setErrorMsg(isEnglish ? 'Connection failed. Check your network and reconnect.' : '接続に失敗しました: ' + String(e))
            setStatus('disconnected')
        } finally {
            setIsConnecting(false)
        }
    }

    const pcEmail = pcAccount?.emailAddress?.toLowerCase()
    const registeredDeviceEmails = (devices ?? [])
        .map((d) => d.google_account_email)
        .filter((email): email is string => !!email)
    const hasAccountMismatch = !!pcEmail && registeredDeviceEmails.some((email) => email.toLowerCase() !== pcEmail)
    const hasRegisteredDevice = (devices ?? []).length > 0
    const pcConnected = status === 'connected' && !!pcAccount?.emailAddress
    const accountsReady = pcConnected && hasRegisteredDevice && !hasAccountMismatch
    const sendEnabled = settings.iphone_send_enabled

    // 「次に何をすればよいか」の一文。状況に応じて切り替える
    const nextAction = (() => {
        if (!sendEnabled) return isEnglish ? 'Turn on “Enable iPhone Send” above.' : '上の「iPhone送信を有効にする」をONにしてください。'
        if (hasAccountMismatch) return isEnglish ? 'Reconnect the PC and iPhone using the same Google account.' : 'PCとiPhoneで同じGoogleアカウントに再接続してください。'
        if (!pcConnected) return isEnglish ? 'Step 1: Connect the PC to Google Drive.' : 'Step 1：PCをGoogleドライブに接続してください。'
        if (!hasRegisteredDevice) return isEnglish ? 'Step 2: Open the QR code on iPhone and add the app to the Home Screen.' : 'Step 2：iPhoneでQRコードを開き、「ホーム画面に追加」してください。'
        return isEnglish ? 'Ready. Right-click a note and choose “Send to iPhone”.' : '準備完了です。付箋を右クリック →「iPhoneに表示」で送れます。'
    })()

    const overallStatus: { label: string; tone: 'gray' | 'amber' | 'green' } = (() => {
        if (!sendEnabled) return { label: 'OFF', tone: 'gray' }
        if (hasAccountMismatch) return { label: isEnglish ? 'Action required' : '確認が必要', tone: 'amber' }
        if (accountsReady) return { label: isEnglish ? 'Ready' : '準備完了', tone: 'green' }
        return { label: isEnglish ? 'Setting up' : 'セットアップ中', tone: 'gray' }
    })()

    const handleCopy = () => {
        navigator.clipboard.writeText(PWA_URL).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        })
    }

    const handleDiagnose = async () => {
        setDiagnosticLoading(true)
        setDiagnosticError(null)
        setDiagnostic(null)
        try {
            const { invoke } = await import('@tauri-apps/api/core')
            const result = await invoke<IphoneConnectionDiagnostic>('fusen_diagnose_iphone_connection')
            setDiagnostic(result)
        } catch (e) {
            setDiagnosticError(String(e))
        } finally {
            setDiagnosticLoading(false)
        }
    }

    return (
        <div className="space-y-6">
            <div className="mb-4">
                <h2 className="text-3xl font-black tracking-tight text-gray-900 mb-2">{isEnglish ? 'iPhone Sync' : 'iPhone連携'}</h2>
                <p className="text-gray-500 text-sm">{isEnglish ? 'Send sticky notes written on your PC to iPhone.' : 'PCで書いた付箋をiPhoneに送れるようにします。'}</p>
            </div>
            <Separator />

            {/* ① ON/OFF スイッチ */}
            <SettingsItemCard number={1} title={isEnglish ? 'Use iPhone Sync' : 'iPhone連携を使う'} description={isEnglish ? 'Allow PC sticky notes to be sent to iPhone.' : 'PCの付箋をiPhoneへ送れるようにします。'} current={sendEnabled ? (isEnglish ? 'On' : 'オン') : (isEnglish ? 'Off' : 'オフ')}>
            <div className="flex items-center justify-between">
                <div className="min-w-0 pr-6">
                    <Label className="text-base font-bold text-gray-900">{t('settings.iphone.sendEnabled')}</Label>
                    <p className="mt-1 text-sm text-gray-500">
                        {isEnglish ? 'When off: the command remains visible in the right-click menu, but notes cannot be sent.' : 'OFFのとき：右クリックメニューには表示されますが、iPhoneへ送信できません。'}
                    </p>
                </div>
                <Switch
                    checked={settings.iphone_send_enabled}
                    onCheckedChange={(val) => onUpdate("iphone_send_enabled", val)}
                />
            </div>
            </SettingsItemCard>

            {/* OFF のときの注釈 */}
            {!sendEnabled && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    {isEnglish ? 'Turn on “Enable iPhone Send” above to use the setup steps below.' : '上の「iPhone送信を有効にする」をONにすると、下のセットアップ手順が使えるようになります。'}
                </div>
            )}

            {/* ② 接続セットアップ（OFFのときはグレーアウト） */}
            <div className={!sendEnabled ? 'hidden' : ''}>
                <div className="space-y-4">
                <SettingsItemCard number={2} title={isEnglish ? 'Initial Setup' : '初期設定'} description={isEnglish ? 'Connect the PC and iPhone using the same Google account.' : 'PCとiPhoneを同じGoogleアカウントで接続します。'} current={overallStatus.label}>
                <div className="space-y-5">
                    {/* ヘッダ：状態バッジ */}
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <h3 className="text-lg font-bold text-gray-900">{isEnglish ? 'Setup' : 'セットアップ'}</h3>
                            <p className="text-sm text-gray-500 mt-1">{isEnglish ? 'Complete the steps in order. Finished steps show a check mark.' : '上から順に進めてください。完了したステップは ✓ になります。'}</p>
                        </div>
                        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                            overallStatus.tone === 'green'
                                ? 'bg-green-100 text-green-700'
                                : overallStatus.tone === 'amber'
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-slate-100 text-slate-600'
                        }`}>
                            {overallStatus.label}
                        </span>
                    </div>

                    {/* Step 1: PC で Drive 接続 */}
                    <div className={`rounded-md border px-4 py-4 ${pcConnected ? 'border-green-100 bg-green-50' : 'border-gray-100 bg-gray-50'}`}>
                        <div className="flex items-start gap-3">
                            <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                pcConnected ? 'bg-green-500 text-white' : 'bg-white text-gray-500 border border-gray-200'
                            }`}>
                                {pcConnected ? '✓' : '1'}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-gray-800">{isEnglish ? 'Connect the PC to Google Drive' : 'PCをGoogleドライブに接続'}</p>
                                {status === 'loading' ? (
                                    <p className="text-xs text-gray-400 mt-1">{isEnglish ? 'Checking...' : '確認中...'}</p>
                                ) : pcConnected ? (
                                    <div className="mt-2 flex items-center gap-2">
                                        {pcAccount?.photoLink && (
                                            <img src={pcAccount.photoLink} alt="" className="h-5 w-5 rounded-full" />
                                        )}
                                        <span className="text-sm text-gray-700 truncate">{pcAccount?.emailAddress}</span>
                                        <Button variant="outline" size="sm" onClick={handleConnect} disabled={isConnecting} className="ml-auto">
                                            {isEnglish ? 'Reconnect' : '再接続'}
                                        </Button>
                                    </div>
                                ) : (
                                    <div className="mt-2">
                                        <p className="text-xs text-gray-500 mb-2">{isEnglish ? 'Connect to your Google Drive to transfer sticky note data between the PC and iPhone.' : '付箋データをPCとiPhoneで受け渡すため、あなたのGoogleドライブに接続します。'}</p>
                                        <Button onClick={handleConnect} disabled={isConnecting} size="sm">
                                            {isConnecting ? (
                                                <><div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />{isEnglish ? 'Connecting...' : '接続中...'}</>
                                            ) : (
                                                <><Smartphone className="mr-2 h-4 w-4" />{isEnglish ? 'Connect to Google Drive' : 'Googleドライブに接続'}</>
                                            )}
                                        </Button>
                                    </div>
                                )}
                                {errorMsg && (
                                    <p className="text-xs text-amber-700 bg-amber-50 rounded p-2 mt-2">{errorMsg}</p>
                                )}
                                {iphoneDriveDisconnected && pcConnected && (
                                    <p className="text-xs text-amber-700 bg-amber-50 rounded p-2 mt-2">
                                        {isEnglish ? 'The Drive connection may be disconnected. Try reconnecting.' : 'Driveとの接続が切れている可能性があります。「再接続」を試してください。'}
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Step 2: iPhone をホーム画面に追加（QR） */}
                    <div className={`rounded-md border px-4 py-4 ${hasRegisteredDevice ? 'border-green-100 bg-green-50' : pcConnected ? 'border-blue-100 bg-blue-50' : 'border-gray-100 bg-gray-50'}`}>
                        <div className="flex items-start gap-3">
                            <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                hasRegisteredDevice ? 'bg-green-500 text-white' : pcConnected ? 'bg-blue-500 text-white' : 'bg-white text-gray-500 border border-gray-200'
                            }`}>
                                {hasRegisteredDevice ? '✓' : '2'}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-gray-800">{isEnglish ? 'Add the iPhone app to the Home Screen' : 'iPhone版をホーム画面に追加'}</p>
                                {hasRegisteredDevice ? (
                                    <p className="text-xs text-green-700 mt-1">{isEnglish ? 'Added. Ore No Fusen can now be launched from the iPhone.' : '追加済みです。iPhone側からも俺の付箋が起動できます。'}</p>
                                ) : (
                                    <>
                                        <p className="text-xs text-gray-500 mt-1 mb-3">{isEnglish ? 'Scan the QR code with the iPhone camera, open the URL in Safari, and choose “Add to Home Screen”.' : 'QRコードをiPhoneのカメラで読み取り、SafariでURLを開いて「ホーム画面に追加」してください。'}</p>
                                        <div className="flex items-start gap-4">
                                            <div className="flex-shrink-0">
                                                <QrCodeCanvas url={PWA_URL} />
                                            </div>
                                            <div className="flex flex-col gap-2 min-w-0 flex-1">
                                                <code className="text-xs font-mono text-gray-700 bg-white border border-gray-200 rounded px-2 py-1.5 truncate block">
                                                    {PWA_URL}
                                                </code>
                                                <button
                                                    onClick={handleCopy}
                                                    className={`flex items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                                                        copied
                                                            ? 'border-green-300 bg-green-50 text-green-700'
                                                            : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                                                    }`}
                                                >
                                                    {copied ? (isEnglish ? '✓ Copied' : '✓ コピーしました') : (isEnglish ? 'Copy URL' : 'URLをコピー')}
                                                </button>
                                                <p className="text-[11px] text-gray-400 leading-relaxed">
                                                    {isEnglish ? 'Open the URL in Safari → Share → Add to Home Screen' : 'SafariでURLを開く → 共有ボタン → 「ホーム画面に追加」'}
                                                </p>
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Step 3: iPhone 側で Drive 接続 */}
                    <div className={`rounded-md border px-4 py-4 ${
                        hasAccountMismatch
                            ? 'border-amber-200 bg-amber-50'
                            : hasRegisteredDevice && !hasAccountMismatch
                                ? 'border-green-100 bg-green-50'
                                : pcConnected
                                    ? 'border-gray-100 bg-gray-50'
                                    : 'border-gray-100 bg-gray-50'
                    }`}>
                        <div className="flex items-start gap-3">
                            <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                hasAccountMismatch
                                    ? 'bg-amber-500 text-white'
                                    : hasRegisteredDevice && !hasAccountMismatch
                                        ? 'bg-green-500 text-white'
                                        : 'bg-white text-gray-500 border border-gray-200'
                            }`}>
                                {hasAccountMismatch ? '!' : hasRegisteredDevice ? '✓' : '3'}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-gray-800">{isEnglish ? 'Connect the same Google account on iPhone' : 'iPhone側で同じGoogleアカウントに接続'}</p>
                                {hasAccountMismatch ? (
                                    <p className="text-xs text-amber-800 mt-1">
                                        {isEnglish ? 'The PC and iPhone use different Google accounts. Reconnect them with the same account.' : 'PCとiPhoneで違うGoogleアカウントが使われています。同じアカウントで再接続してください。'}
                                    </p>
                                ) : hasRegisteredDevice ? (
                                    <p className="text-xs text-green-700 mt-1">
                                        {registeredDeviceEmails[0] ?? (isEnglish ? 'A notification device was registered.' : '通知デバイスが登録されました。')}
                                    </p>
                                ) : (
                                    <p className="text-xs text-gray-500 mt-1">
                                        {isEnglish ? 'Open the iPhone app and sign in with the same Google account as the PC. This step is complete when a check mark appears.' : 'iPhone版アプリを開いたら、PCと同じGoogleアカウントでログインしてください。ここに ✓ が付けば完了です。'}
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* 次にやること */}
                    <div className={`rounded-md px-4 py-3 text-sm ${
                        overallStatus.tone === 'green'
                            ? 'bg-green-50 text-green-800 border border-green-200'
                            : overallStatus.tone === 'amber'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-blue-50 text-blue-800 border border-blue-200'
                    }`}>
                        <span className="font-semibold">{isEnglish ? 'Next: ' : '次にやること：'}</span>{nextAction}
                    </div>
                </div>
                </SettingsItemCard>

                {/* ③ 接続済み iPhone 一覧（接続済みで端末がいるときだけ） */}
                <SettingsItemCard number={3} title={isEnglish ? 'Connected Devices' : '接続済み端末'} description={isEnglish ? 'Review, add, or remove connected iPhones and iPads.' : '接続済みのiPhone・iPadを確認、追加、削除します。'} current={isEnglish ? `${devices?.length ?? 0} devices` : `${devices?.length ?? 0}台`}>
                {pcConnected && hasRegisteredDevice && (
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="font-semibold text-gray-800 text-sm">{isEnglish ? 'Connected iPhones / iPads' : '接続済みのiPhone / iPad'}</h3>
                            <button
                                onClick={loadDevices}
                                disabled={devicesLoading}
                                className="text-xs text-gray-500 hover:text-gray-700 border border-gray-200 rounded px-2 py-1"
                            >
                                {devicesLoading ? (isEnglish ? 'Loading...' : '読み込み中...') : (isEnglish ? 'Refresh' : '更新')}
                            </button>
                        </div>
                        <div className="space-y-2">
                            {devices!.map((d) => (
                                <div key={d.device_id} className="flex items-center justify-between rounded-md border border-gray-100 bg-gray-50 px-3 py-2 gap-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="text-sm font-medium text-gray-700">
                                            {d.device_name ?? endpointLabel(d.endpoint)}
                                        </div>
                                        <div className="text-xs text-gray-400 mt-0.5">{formatDate(d.registered_at, isEnglish)}</div>
                                        {d.google_account_email && (
                                            <div className={`text-xs mt-0.5 ${pcEmail && d.google_account_email.toLowerCase() !== pcEmail ? 'text-amber-700 font-medium' : 'text-gray-500'}`}>
                                                {d.google_account_email}
                                                {d.google_account_name && (
                                                    <span className="text-gray-400"> / {d.google_account_name}</span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <button
                                        disabled={deletingId === d.device_id}
                                        onClick={async () => {
                                            if (!confirm(isEnglish ? `Remove “${d.device_name ?? 'this device'}”?\nYou cannot send to this iPhone until it is registered again.` : `「${d.device_name ?? 'このデバイス'}」を削除しますか？\nこのiPhoneで再登録するまで送信できなくなります。`)) return
                                            setDeletingId(d.device_id)
                                            try {
                                                const { invoke } = await import('@tauri-apps/api/core')
                                                await invoke('fusen_delete_push_device', { deviceId: d.device_id })
                                                setDevices(prev => prev ? prev.filter(x => x.device_id !== d.device_id) : prev)
                                            } catch (e) {
                                                alert(isEnglish ? 'Removal failed. Please try again.' : '削除に失敗しました: ' + String(e))
                                            } finally {
                                                setDeletingId(null)
                                            }
                                        }}
                                        className="text-xs text-red-400 hover:text-red-600 flex-shrink-0 disabled:opacity-40"
                                    >
                                        {deletingId === d.device_id ? (isEnglish ? 'Removing...' : '削除中...') : (isEnglish ? 'Remove' : '削除')}
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
                {(!pcConnected || !hasRegisteredDevice) && (
                    <p className="text-sm text-slate-500">{isEnglish ? 'Connected devices can be managed here after initial setup is complete.' : '初期設定が完了すると、接続済み端末をここで管理できます。'}</p>
                )}

                {/* ④ もう一台のiPhone / iPadを追加（接続済み&登録済みのときだけ折りたたみで表示） */}
                {pcConnected && hasRegisteredDevice && (
                    <details className="mt-3 rounded-lg border border-slate-200 bg-white group">
                        <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 hover:bg-slate-50/70 rounded-lg">
                            <Smartphone className="h-4 w-4 shrink-0 text-slate-500" />
                            <span className="flex-1 text-sm font-semibold text-slate-700">
                                {isEnglish ? 'Add another iPhone / iPad' : 'もう一台のiPhone / iPadを追加する'}
                            </span>
                            <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-90" />
                        </summary>
                        <div className="px-5 pb-5 pt-1 border-t border-slate-100">
                            <p className="text-xs text-gray-500 mb-3 mt-3">
                                {isEnglish ? 'On the iPhone or iPad you want to add, open the URL below in Safari and choose “Add to Home Screen”.' : '追加したいiPhone / iPadのSafariで、下のURLを開いて「ホーム画面に追加」してください。'}
                            </p>
                            <div className="flex items-start gap-4">
                                <div className="flex-shrink-0">
                                    <QrCodeCanvas url={PWA_URL} />
                                </div>
                                <div className="flex flex-col gap-2 min-w-0 flex-1">
                                    <code className="text-xs font-mono text-gray-700 bg-gray-50 border border-gray-200 rounded px-2 py-1.5 truncate block">
                                        {PWA_URL}
                                    </code>
                                    <button
                                        onClick={handleCopy}
                                        className={`flex items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                                            copied
                                                ? 'border-green-300 bg-green-50 text-green-700'
                                                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                                        }`}
                                    >
                                        {copied ? (isEnglish ? '✓ Copied' : '✓ コピーしました') : (isEnglish ? 'Copy URL' : 'URLをコピー')}
                                    </button>
                                    <p className="text-[11px] text-gray-400 leading-relaxed">
                                        {isEnglish ? 'Open the URL in Safari → Share → Add to Home Screen' : 'SafariでURLを開く → 共有ボタン → 「ホーム画面に追加」'}
                                    </p>
                                </div>
                            </div>
                        </div>
                    </details>
                )}
                </SettingsItemCard>

                <SettingsItemCard number={4} title={isEnglish ? 'Connection Diagnostics' : '接続診断'} description={isEnglish ? 'Check the connection when notes cannot be sent to iPhone.' : 'iPhoneへ送れないときに接続状態を確認します。'}>
                <div>
                    <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-800">{isEnglish ? 'Connection Troubleshooting' : '困ったときの接続診断'}</h3>
                            <p className="mt-1 text-xs leading-5 text-slate-500">
                                {isEnglish ? 'Check readiness when iPhone sending fails. This does not send a notification.' : 'iPhone送信でエラーが出たときに、送信準備だけを確認します。通知は送信しません。'}
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleDiagnose}
                            disabled={diagnosticLoading || !sendEnabled}
                            className="shrink-0"
                        >
                            <Activity className={`mr-2 h-4 w-4 ${diagnosticLoading ? 'animate-pulse' : ''}`} />
                            {diagnosticLoading ? (isEnglish ? 'Diagnosing' : '診断中') : (isEnglish ? 'Diagnose Connection' : '接続を診断')}
                        </Button>
                    </div>

                    {diagnosticError && (
                        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                            {diagnosticError}
                        </div>
                    )}

                    {diagnostic && (
                        <div className={`mt-3 rounded-md border px-3 py-2 text-sm ${
                            diagnostic.status === 'ok'
                                ? 'border-green-200 bg-green-50 text-green-800'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}>
                            <p className="font-semibold">{diagnostic.summary}</p>
                            {diagnostic.action && (
                                <p className="mt-1">{diagnostic.action}</p>
                            )}
                            <details className="mt-2">
                                <summary className="cursor-pointer text-xs font-medium opacity-80">{isEnglish ? 'Diagnostic details' : '確認できたこと'}</summary>
                                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 opacity-90">
                                    {diagnostic.details.map((detail) => (
                                        <li key={detail}>{detail}</li>
                                    ))}
                                </ul>
                            </details>
                        </div>
                    )}
                </div>
                </SettingsItemCard>
                </div>
            </div>
        </div>
    )
}
