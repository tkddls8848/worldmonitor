import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldMasthead, WorldDispatchBar, WorldKeyPlate, WorldBottomShelf, WorldStatusBanner } from '../../src/components/world/WorldChrome';

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

describe('world screen chrome', () => {
  it('renders ticker values, direction and missing-value dash', () => {
    const masthead = new WorldMasthead({ onToggleTheme() {}, onOpenFullView() {}, onTickerClick() {} });
    masthead.setTickerItems(Array.from({ length: 8 }, (_, i) => ({ id: `${i}`, label: `M${i}`, value: i ? 1 : null, changePct: i === 1 ? 2 : i === 2 ? -1 : null, digits: 0 })));
    expect(masthead.element.querySelectorAll('.wfs-ticker-item')).toHaveLength(8);
    const scrollRegion = masthead.element.querySelector<HTMLElement>('[role="region"][aria-label="시세 지표"]');
    expect(scrollRegion?.tabIndex).toBe(0);
    expect(scrollRegion?.querySelector('[data-ticker="7"]')).not.toBeNull();
    expect(masthead.element.textContent).toContain('—');
    expect(masthead.element.querySelector('.is-up')).toBeTruthy();
    expect(masthead.element.querySelector('.is-down')).toBeTruthy();
    masthead.destroy();
  });
  it('turns a vertical wheel over an overflowing ticker into sideways scrolling', () => {
    const masthead = new WorldMasthead({ onToggleTheme() {}, onOpenFullView() {}, onTickerClick() {} });
    const ticker = masthead.element.querySelector<HTMLElement>('.wfs-ticker')!;
    const wheel = (deltaY: number, deltaX = 0) => { const event = new WheelEvent('wheel', { deltaY, deltaX, cancelable: true }); ticker.dispatchEvent(event); return event; };
    expect(wheel(40).defaultPrevented).toBe(false); // nothing overflows yet
    Object.defineProperty(ticker, 'scrollWidth', { value: 3000, configurable: true });
    Object.defineProperty(ticker, 'clientWidth', { value: 1000, configurable: true });
    expect(wheel(40).defaultPrevented).toBe(true);
    expect(ticker.scrollLeft).toBe(40);
    expect(wheel(0, 30).defaultPrevented).toBe(false); // a sideways gesture keeps its native handling
    masthead.destroy();
  });
  it('keeps the last breaking alert and locates it', () => {
    const onLocate = vi.fn(); const bar = new WorldDispatchBar({ onLocate }); document.body.append(bar.element);
    expect(bar.element.querySelector('.wfs-dispatch-headline')?.textContent).toBe('아직 수신한 속보가 없습니다.');
    expect(bar.element.querySelector<HTMLButtonElement>('.wfs-locate')?.hidden).toBe(true);
    expect([...bar.element.querySelectorAll<HTMLButtonElement>('.wfs-page')].every((button) => button.disabled)).toBe(true);
    const alert = { id: 'a', headline: 'Alert headline', source: 'Wire', threatLevel: 'high', timestamp: new Date(), origin: 'rss_alert', corroboration: {} } as never;
    document.dispatchEvent(new CustomEvent('wm:breaking-news', { detail: alert }));
    expect(bar.element.textContent).toContain('Alert headline');
    bar.element.querySelector<HTMLButtonElement>('.wfs-locate')!.click(); expect(onLocate).toHaveBeenCalledWith(alert);
    bar.destroy();
  });
  it('toggles fields and steps/clamps dates; timelapse stops at the end', () => {
    vi.useFakeTimers(); const onFieldsChange = vi.fn(), onDateChange = vi.fn();
    const shelf = new WorldBottomShelf({ onFieldsChange, onDateChange }); document.body.append(shelf.element);
    shelf.setFields([]); shelf.element.querySelector<HTMLButtonElement>('[data-field="military"]')!.click();
    expect(onFieldsChange).toHaveBeenLastCalledWith(['military']);
    shelf.setDates(['2026-11-20', '2026-11-21'], '2026-11-20');
    shelf.element.querySelector<HTMLButtonElement>('[data-date-step="1"]')!.click(); expect(onDateChange).toHaveBeenLastCalledWith('2026-11-21');
    shelf.element.querySelector<HTMLButtonElement>('.wfs-timelapse')!.click(); vi.advanceTimersByTime(1200);
    expect(onDateChange).toHaveBeenLastCalledWith('2026-11-21'); expect(shelf.element.querySelector('.wfs-timelapse')!.textContent).toContain('재생');
    shelf.destroy();
  });
  it('shows the styles for the current map view without duplicate relation keys', () => {
    const key = new WorldKeyPlate();
    key.setView(true, ['tension', 'tension']);
    expect(key.element.querySelector<HTMLElement>('.wfs-cii-scale')?.hidden).toBe(false);
    expect(key.element.querySelector<HTMLElement>('[data-level="4"]')?.style.getPropertyValue('--wfs-swatch-dark')).toBe('rgb(200 46 67)');
    expect([...key.element.querySelectorAll('.wfs-line-key')].map((item) => item.textContent)).toEqual(['긴장']);
    key.setView(false, ['support']);
    expect(key.element.querySelector<HTMLElement>('.wfs-cii-scale')?.hidden).toBe(true);
    expect([...key.element.querySelectorAll('.wfs-line-key')].map((item) => item.textContent)).toEqual(['지원']);
  });
  it('shows map data status states', () => {
    const status = new WorldStatusBanner(); status.setState('loading'); expect(status.element.textContent).toContain('불러오는');
    status.setState('empty'); expect(status.element.textContent).toContain('데이터 없음');
    status.setState('error', '연결 오류'); expect(status.element.textContent).toContain('연결 오류');
    status.setState('ok'); expect(status.element.hidden).toBe(true);
  });
  it('includes labels for the SVG fallback marker shapes', () => {
    const key = new WorldKeyPlate();
    expect(key.element.querySelector('[data-marker="hotspot-elevated"]')?.textContent).toBe('관심 지역');
    expect(key.element.querySelector('[data-marker="hotspot-high"]')?.textContent).toBe('고위험 관심 지역');
    expect(key.element.querySelector('[data-marker="waterway"]')?.textContent).toBe('전략 해상 요충지');
  });
});
