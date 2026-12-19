const historyKey = 'fusen.recentNotes.v1';

export function recentPaths(): string[] {
    try {
        const value = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
        return Array.isArray(value) ? value.filter(p => typeof p === 'string').slice(0, 5) : [];
    } catch { return []; }
}

export function rememberNote(path: string) {
    try {
        const paths = recentPaths();
        if (!path || paths[0] === path) return;
        const key = (p: string) => p.replaceAll('\\', '/').toLowerCase();
        localStorage.setItem(historyKey, JSON.stringify([path, ...paths.filter(p => key(p) !== key(path))].slice(0, 5)));
    } catch { /* Optional history must never interrupt editing. */ }
}

export function clearRecent() {
    localStorage.removeItem(historyKey);
}
