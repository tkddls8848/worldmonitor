import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldClockStrip, WorldEventLog, WorldOpsCounters, WorldThreatBadge } from '@/components/world/WorldOps';
import type { OpsEvent } from '@/types/world-overview';

const created: Array<{ destroy?: () => void; element: HTMLElement }> = [];
afterEach(() => {
  for (const component of created.splice(0)) component.destroy?.();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('world ops components', () => {
  it('renders the Korean threat breakdown and exposes it from the badge button', () => {
    const badge = new WorldThreatBadge();
    created.push(badge);
    document.body.append(badge.element);
    const button = badge.element.querySelector('button')!;
    expect(button.disabled).toBe(true);
    badge.setMetrics({
      threatLevel: 3, threatScore: 48,
      counters: { wars: 2, highConflicts: 11, worsening: 66, sanctionPairs: 200, aiRelations: 54, breaking24h: 0, outages: 0 },
      threatPoints: { wars: 16, highConflicts: 22, worsening: 6, sanctionPairs: 4, breaking24h: 0, outages: 0 },
    });
    expect(button.disabled).toBe(false);
    expect(button.dataset.level).toBe('3');
    expect(button.dataset.threat).toBe('3');
    expect(badge.element.querySelectorAll('.wfs-ops-threat-bar')).toHaveLength(5);
    expect(button.textContent).toBe('3경계점수 48');
    expect(button.getAttribute('aria-label')).toBe('세계 위협 수준 3 · 경계 · 점수 48 · 점수 내역');
    const breakdown = document.getElementById(button.getAttribute('aria-controls')!)!;
    expect(button.getAttribute('popovertarget')).toBe(breakdown.id);
    expect(breakdown.getAttribute('popover')).toBe('auto');
    expect([...breakdown.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      '진행 중 전쟁 2개 · 16점', '고강도 분쟁 11개 · 22점', '악화 관계 66개 · 6점',
      '제재 쌍 200개 · 4점', '최근 24시간 속보 0개 · 0점', '인터넷 차단 0개 · 0점',
    ]);
    expect(breakdown.querySelector('p')?.textContent).toBe(
      '단계 기준 · 최고 위기 80점 이상 / 고위험 60점 이상 / 경계 40점 이상 / 주의 20점 이상 / 평시 0점 이상',
    );
    breakdown.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState: 'open' }));
    expect(button.getAttribute('aria-expanded')).toBe('true');
    breakdown.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState: 'closed' }));
    expect(button.getAttribute('aria-expanded')).toBe('false');
    badge.setMetrics(null);
    expect(button.disabled).toBe(true);
    expect(button.hasAttribute('data-level')).toBe(false);
    expect(button.textContent).toContain('—');
    expect(breakdown.querySelectorAll('li')).toHaveLength(0);
  });

  it('shows the six visible counters and uses an em dash for missing data', () => {
    const counters = new WorldOpsCounters();
    created.push(counters);
    expect(counters.element.querySelectorAll('.wfs-ops-counter')).toHaveLength(6);
    expect(counters.element.querySelectorAll('.wfs-ops-counter-value')).toHaveLength(6);
    counters.setCounters({ wars: 1, highConflicts: 2, worsening: 3, sanctionPairs: 4, aiRelations: 5, breaking24h: 6, outages: 7 });
    expect([...counters.element.querySelectorAll('.wfs-ops-counter-value')].map((item) => item.textContent)).toEqual(['1', '2', '3', '4', '5', '7']);
    counters.setCounters(null);
    expect([...counters.element.querySelectorAll('.wfs-ops-counter-value')].every((item) => item.textContent === '—')).toBe(true);
  });

  it('renders six timezone clocks and updates the shared ticker while started', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const clocks = new WorldClockStrip();
    created.push(clocks);
    expect(clocks.element.querySelectorAll('.wfs-ops-clock')).toHaveLength(6);
    clocks.start();
    expect(clocks.element.querySelector('.wfs-ops-clock-time')?.textContent).toBe('00:00');
    vi.advanceTimersByTime(1_000);
    expect(vi.getTimerCount()).toBe(1);
    clocks.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('renders event severity, KST time, country selection, and safe source links', () => {
    const onSelectCountry = vi.fn();
    const log = new WorldEventLog({ onSelectCountry });
    created.push(log);
    const event: OpsEvent = {
      id: 'e1', at: Date.parse('2026-01-01T00:00:00Z'), kind: 'breaking', title: '<img src=x onerror=alert(1)>',
      iso2: 'KR', severity: 'critical', url: 'https://example.com/story',
    };
    log.setEvents([event, { ...event, id: 'outage', kind: 'outage', title: '인터넷 차단' }]);
    const row = log.element.querySelector('.wfs-ops-event');
    expect(row?.querySelector('[data-severity="critical"]')).not.toBeNull();
    expect(row?.querySelector('time')?.textContent).toBe('09:00');
    expect(row?.querySelector('.wfs-ops-event-title')?.textContent).toBe(event.title);
    expect(row?.querySelector('img')).toBeNull();
    const link = row?.querySelector('a');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer');
    expect(log.element.querySelector('[data-kind="outage"]')).not.toBeNull();
    (row?.querySelector('button') as HTMLButtonElement).click();
    expect(onSelectCountry).toHaveBeenCalledWith('KR');
    log.setEvents([]);
    expect(log.element.textContent).toContain('기록된 이벤트가 없습니다');
  });
});
