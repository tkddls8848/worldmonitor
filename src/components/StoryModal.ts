import type { StoryData } from '@/services/story-data';
// renderStoryToCanvas is dynamic-imported at its call site (#4486) so story-renderer
// stays off the eager boot graph; this is the second of its two eager edges (the
// other is country-intel). renderAndDisplay runs on story-modal open (interaction).
import { t } from '@/services/i18n';
import { setTrustedHtml, trustedHtml } from '@/utils/dom-utils';
import { createFocusTrap, type FocusTrap } from '@/utils/focus-trap';
import { LatestRequestGuard } from '@/utils/latest-request-guard';
import { declareOverlay } from '@/utils/open-modal';


let modalEl: HTMLElement | null = null;
let focusTrap: FocusTrap | null = null;
let currentDataUrl: string | null = null;
let currentData: StoryData | null = null;
const storyRenderGuard = new LatestRequestGuard();

function storyEscHandler(e: KeyboardEvent): void {
  if (e.key === 'Escape') closeStoryModal();
}

export function openStoryModal(data: StoryData): void {
  closeStoryModal();
  const generation = storyRenderGuard.begin();
  currentData = data;

  modalEl = document.createElement('div');
  modalEl.className = 'story-modal-overlay';
  modalEl.setAttribute('role', 'dialog');
  modalEl.setAttribute('aria-modal', 'true');
  // A generated share card; a reload regenerates it from the same data.
  declareOverlay(modalEl, { reload: 'safe' });
  setTrustedHtml(modalEl, trustedHtml(`
    <div class="story-modal">
      <button class="story-close-x" aria-label="${t('modals.story.close')}">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M15 5L5 15M5 5l10 10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
      <div class="story-modal-content">
        <div class="story-loading">
          <div class="story-spinner"></div>
          <span>${t('modals.story.generating')}</span>
        </div>
      </div>
      <div class="story-share-bar" style="display:none">
        <button class="story-share-btn story-save" title="${t('modals.story.save')}">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span>${t('modals.story.save')}</span>
        </button>
      </div>
    </div>
  `, "legacy direct innerHTML migration"));

  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) closeStoryModal();
  });
  document.addEventListener('keydown', storyEscHandler);
  modalEl.querySelector('.story-close-x')?.addEventListener('click', closeStoryModal);
  modalEl.querySelector('.story-save')?.addEventListener('click', downloadStory);

  document.body.appendChild(modalEl);
  focusTrap = createFocusTrap(modalEl, {
    initialFocus: () => modalEl?.querySelector<HTMLElement>('.story-close-x') ?? null,
  });
  focusTrap.activate();

  requestAnimationFrame(async () => {
    if (!storyRenderGuard.isCurrent(generation) || !modalEl) return;
    try {
      await renderAndDisplay(data, generation);
    } catch (err) {
      console.error('[StoryModal] Render error:', err);
      if (!storyRenderGuard.isCurrent(generation)) return;
      const content = modalEl?.querySelector('.story-modal-content');
      if (content) setTrustedHtml(content, trustedHtml(`<div class="story-error">${t('modals.story.error')}</div>`, "legacy direct innerHTML migration"));
    }
  });
}

async function renderAndDisplay(data: StoryData, generation: number): Promise<void> {
  const { renderStoryToCanvas } = await import('@/services/story-renderer');
  if (!storyRenderGuard.isCurrent(generation)) return;
  const canvas = await renderStoryToCanvas(data);
  if (!storyRenderGuard.isCurrent(generation)) return;
  currentDataUrl = canvas.toDataURL('image/png');

  const content = modalEl?.querySelector('.story-modal-content');
  if (!storyRenderGuard.isCurrent(generation) || !content) return;
  setTrustedHtml(content, trustedHtml('', "legacy direct innerHTML migration"));
  const img = document.createElement('img');
  img.className = 'story-image';
  img.src = currentDataUrl;
  img.alt = `${data.countryName} Intelligence Story`;
  content.appendChild(img);

  const shareBar = modalEl?.querySelector('.story-share-bar') as HTMLElement;
  if (!storyRenderGuard.isCurrent(generation)) return;
  if (shareBar) shareBar.style.display = 'flex';
}

export function closeStoryModal(): void {
  storyRenderGuard.begin();
  if (modalEl) {
    focusTrap?.deactivate();
    focusTrap = null;
    modalEl.remove();
    modalEl = null;
    currentDataUrl = null;
    currentData = null;
    document.removeEventListener('keydown', storyEscHandler);
  }
}

function downloadStory(): void {
  if (!currentDataUrl) return;
  const a = document.createElement('a');
  a.href = currentDataUrl;
  a.download = `worldmonitor-${currentData?.countryCode.toLowerCase() || 'story'}-${Date.now()}.png`;
  a.click();
  flashButton('.story-save', t('modals.story.saved'), t('modals.story.save'));
}

function flashButton(selector: string, flashText: string, originalText: string): void {
  const btn = modalEl?.querySelector(selector) as HTMLButtonElement;
  if (!btn) return;
  const span = btn.querySelector('span');
  if (span) {
    span.textContent = flashText;
    setTimeout(() => { if (span) span.textContent = originalText; }, 2500);
  }
}
