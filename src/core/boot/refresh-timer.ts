/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

export function createRefreshTimer(interval: number) {
  let timer: number | undefined;

  function stop(): void {
    window.clearTimeout(timer);
  }

  function schedule(updatedAt: number, refresh: () => void): void {
    stop();
    if (!document.hidden) {
      timer = window.setTimeout(refresh, Math.max(0, updatedAt + interval - Date.now()));
    }
  }

  return { stop, schedule };
}
