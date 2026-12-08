import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

export interface PagedPngExportOptions {
  sourceElement: HTMLElement;
  documentTitle: string;
  periodSummaryText: string;
  fileBaseName: string;
  pixelRatio?: number;
  pageWidth?: number;
  maxPageHeight?: number;
  onProgress?: (current: number, total: number) => void;
}

export interface PagedPdfExportOptions extends PagedPngExportOptions {
  orientation?: 'portrait' | 'landscape';
}

export interface PagedPngExportResult {
  pageCount: number;
  fileNames: string[];
}

export interface PagedPdfExportResult {
  pageCount: number;
  fileName: string;
}

const DEFAULT_PAGE_WIDTH = 820;
const DEFAULT_MAX_PAGE_HEIGHT = 1140; // ~1:1.39 proportional A4 portrait
const PAGE_PAD_X = 28;
const PAGE_PAD_Y = 24;
const BLOCK_GAP = 14;

function waitFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    const step = (remaining: number) => {
      if (remaining <= 0) {
        resolve();
        return;
      }
      requestAnimationFrame(() => step(remaining - 1));
    };
    step(count);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createBadgeEl(pageNum: number, totalPages: number): HTMLElement {
  const badge = document.createElement('span');
  badge.className =
    'inline-flex items-center px-2 py-0.5 rounded border border-slate-300 bg-slate-100 font-mono text-[10.5px] font-bold text-slate-900 tabular-nums';
  badge.textContent = `Hal. ${pageNum} / ${totalPages}`;
  return badge;
}

function createContinuationHeader(
  documentTitle: string,
  periodSummaryText: string,
  pageNum: number,
  totalPages: number
): HTMLElement {
  const header = document.createElement('div');
  header.className =
    'border-b-2 border-slate-900 pb-2.5 flex items-center justify-between gap-3';

  const left = document.createElement('div');
  left.className = 'min-w-0';

  const brand = document.createElement('p');
  brand.className = 'text-[9.5px] font-bold uppercase tracking-wider text-blue-800';
  brand.textContent = 'PT KARUNIA ARMADA INDONESIA · IP HAULING';

  const title = document.createElement('h2');
  title.className = 'text-sm font-bold tracking-tight text-slate-900 mt-0.5';
  title.textContent = `${documentTitle} `;

  const contTag = document.createElement('span');
  contTag.className = 'text-xs font-medium text-slate-500';
  contTag.textContent = '(Lanjutan)';
  title.appendChild(contTag);

  left.appendChild(brand);
  left.appendChild(title);

  if (periodSummaryText.trim()) {
    const meta = document.createElement('p');
    meta.className = 'text-[10.5px] text-slate-600 mt-0.5 truncate';
    meta.textContent = periodSummaryText;
    left.appendChild(meta);
  }

  const right = document.createElement('div');
  right.className = 'shrink-0 flex flex-col items-end gap-1';
  right.appendChild(createBadgeEl(pageNum, totalPages));

  header.appendChild(left);
  header.appendChild(right);
  return header;
}

function createSectionContinuationBanner(sourceHeader: HTMLElement | null): HTMLElement | null {
  if (!sourceHeader) return null;
  const clone = sourceHeader.cloneNode(true) as HTMLElement;
  const heading = clone.tagName === 'H2' ? clone : clone.querySelector('h2');
  if (heading) {
    const tag = document.createElement('span');
    tag.className = 'ml-1.5 font-medium normal-case text-slate-500';
    tag.textContent = '(Lanjutan)';
    heading.appendChild(tag);
  }
  return clone;
}

function decorateLetterheadPageBadge(
  letterhead: HTMLElement,
  pageNum: number,
  totalPages: number
): void {
  const rightCol = letterhead.querySelector('[data-png-letterhead-meta]') as HTMLElement | null;
  const badgeWrap = document.createElement('div');
  badgeWrap.className = 'pt-0.5';
  badgeWrap.appendChild(createBadgeEl(pageNum, totalPages));
  if (rightCol) {
    rightCol.appendChild(badgeWrap);
  } else {
    letterhead.appendChild(badgeWrap);
  }
}

function decorateFooterPageNumber(
  footer: HTMLElement,
  pageNum: number,
  totalPages: number
): void {
  const rightSpan = footer.lastElementChild as HTMLElement | null;
  if (rightSpan) {
    const pageSpan = document.createElement('span');
    pageSpan.className = 'ml-2 font-bold text-slate-800';
    pageSpan.textContent = `· Hal. ${pageNum}/${totalPages}`;
    rightSpan.appendChild(pageSpan);
  }
}

function createPageShell(pageWidth: number): HTMLElement {
  const page = document.createElement('div');
  page.style.width = `${pageWidth}px`;
  page.style.padding = `${PAGE_PAD_Y}px ${PAGE_PAD_X}px`;
  page.style.display = 'flex';
  page.style.flexDirection = 'column';
  page.style.gap = `${BLOCK_GAP}px`;
  page.style.backgroundColor = '#ffffff';
  page.style.color = '#0f172a';
  page.style.boxSizing = 'border-box';
  return page;
}

interface RenderedPageImage {
  dataUrl: string;
  width: number;
  height: number;
}

async function renderReportPageImages(
  options: PagedPngExportOptions
): Promise<RenderedPageImage[]> {
  const {
    sourceElement,
    documentTitle,
    periodSummaryText,
    fileBaseName,
    pixelRatio = 2,
    pageWidth = DEFAULT_PAGE_WIDTH,
    maxPageHeight = DEFAULT_MAX_PAGE_HEIGHT,
    onProgress,
  } = options;

  const innerWidth = pageWidth - PAGE_PAD_X * 2;
  const maxContentHeight = maxPageHeight - PAGE_PAD_Y * 2;

  // Off-screen measurement & staging root at exact desktop/A4 width
  const stagingRoot = document.createElement('div');
  stagingRoot.style.position = 'fixed';
  stagingRoot.style.left = '0';
  stagingRoot.style.top = '0';
  stagingRoot.style.width = `${pageWidth}px`;
  stagingRoot.style.zIndex = '-9999';
  stagingRoot.style.pointerEvents = 'none';
  stagingRoot.style.backgroundColor = '#ffffff';
  stagingRoot.style.opacity = '1';
  document.body.appendChild(stagingRoot);

  const measureBox = document.createElement('div');
  measureBox.style.width = `${innerWidth}px`;
  measureBox.style.display = 'flex';
  measureBox.style.flexDirection = 'column';
  measureBox.style.gap = `${BLOCK_GAP}px`;
  measureBox.style.backgroundColor = '#ffffff';
  measureBox.style.color = '#0f172a';
  stagingRoot.appendChild(measureBox);

  const measureHeight = (el: HTMLElement): number => {
    measureBox.innerHTML = '';
    measureBox.appendChild(el);
    return Math.ceil(el.getBoundingClientRect().height);
  };

  try {
    const letterheadSource = sourceElement.querySelector('[data-png-letterhead]') as HTMLElement | null;
    const footerSource = sourceElement.querySelector('[data-png-footer]') as HTMLElement | null;

    // Estimate fixed chrome heights on Page 1 vs Page 2+
    let letterheadHeight = 0;
    if (letterheadSource) {
      const lhProbe = letterheadSource.cloneNode(true) as HTMLElement;
      decorateLetterheadPageBadge(lhProbe, 1, 9);
      letterheadHeight = measureHeight(lhProbe);
    }

    const contHeaderProbe = createContinuationHeader(documentTitle, periodSummaryText, 2, 9);
    const contHeaderHeight = measureHeight(contHeaderProbe);

    let footerHeight = 28;
    if (footerSource) {
      const fProbe = footerSource.cloneNode(true) as HTMLElement;
      decorateFooterPageNumber(fProbe, 1, 9);
      footerHeight = measureHeight(fProbe);
    }

    const firstPageBodyLimit = Math.max(
      360,
      maxContentHeight - (letterheadHeight > 0 ? letterheadHeight + BLOCK_GAP : 0) - footerHeight - BLOCK_GAP
    );
    const nextPageBodyLimit = Math.max(
      400,
      maxContentHeight - contHeaderHeight - BLOCK_GAP - footerHeight - BLOCK_GAP
    );

    const pages: HTMLElement[][] = [[]];
    let currentBodyHeight = 0;

    const getCurrentLimit = () => (pages.length === 1 ? firstPageBodyLimit : nextPageBodyLimit);

    const startNewPage = () => {
      if (pages[pages.length - 1].length === 0) return;
      pages.push([]);
      currentBodyHeight = 0;
    };

    const appendToCurrentPage = (el: HTMLElement, measuredH: number) => {
      const current = pages[pages.length - 1];
      const gap = current.length > 0 ? BLOCK_GAP : 0;
      current.push(el);
      currentBodyHeight += gap + measuredH;
    };

    const placeAtomicNode = (
      node: HTMLElement,
      sectionHeaderIfStarted?: HTMLElement | null
    ) => {
      const h = measureHeight(node);
      const limit = getCurrentLimit();
      const current = pages[pages.length - 1];
      const gap = current.length > 0 ? BLOCK_GAP : 0;

      if (current.length > 0 && currentBodyHeight + gap + h > limit) {
        startNewPage();
        if (sectionHeaderIfStarted) {
          const contSec = createSectionContinuationBanner(sectionHeaderIfStarted);
          if (contSec) {
            const ch = measureHeight(contSec);
            appendToCurrentPage(contSec, ch);
          }
        }
      }

      appendToCurrentPage(node, h);
    };

    const placeTableWrap = (
      tableWrapSource: HTMLElement,
      sectionHeader: HTMLElement | null,
      pendingSectionHeader: HTMLElement | null
    ): boolean => {
      const tableSource = tableWrapSource.querySelector('table');
      const theadSource = tableSource?.querySelector('thead');
      const tbodySource = tableSource?.querySelector('tbody');
      const rows = tbodySource ? Array.from(tbodySource.children) as HTMLElement[] : [];

      if (!tableSource || !theadSource || !tbodySource || rows.length <= 1) {
        const clone = tableWrapSource.cloneNode(true) as HTMLElement;
        if (pendingSectionHeader) {
          const wrapper = document.createElement('div');
          wrapper.className = 'flex flex-col gap-2';
          wrapper.appendChild(pendingSectionHeader);
          wrapper.appendChild(clone);
          placeAtomicNode(wrapper, null);
        } else {
          placeAtomicNode(clone, sectionHeader);
        }
        return false;
      }

      // Build an empty table shell to measure thead height + individual row heights accurately
      const makeTableShell = (chunkRows: HTMLElement[]): HTMLElement => {
        const wrapClone = tableWrapSource.cloneNode(false) as HTMLElement;
        const tblClone = tableSource.cloneNode(false) as HTMLElement;
        const thClone = theadSource.cloneNode(true) as HTMLElement;
        const tbClone = tbodySource.cloneNode(false) as HTMLElement;
        chunkRows.forEach((r) => tbClone.appendChild(r.cloneNode(true)));
        tblClone.appendChild(thClone);
        tblClone.appendChild(tbClone);
        wrapClone.appendChild(tblClone);
        return wrapClone;
      };

      const theadHeight = measureHeight(makeTableShell([]));
      const rowHeights = rows.map((r) => {
        const single = makeTableShell([r]);
        return Math.max(16, measureHeight(single) - theadHeight);
      });

      const pendingH = pendingSectionHeader ? measureHeight(pendingSectionHeader) + 8 : 0;
      const minStartHeight = pendingH + theadHeight + rowHeights[0] + (rowHeights[1] ?? 0);

      // Avoid leaving just a tiny 1-row stub at the very bottom of a page
      if (
        pages[pages.length - 1].length > 0 &&
        currentBodyHeight + BLOCK_GAP + minStartHeight > getCurrentLimit()
      ) {
        startNewPage();
      }

      let rowIdx = 0;
      let isFirstChunk = true;

      while (rowIdx < rows.length) {
        if (!isFirstChunk) {
          startNewPage();
          const contSec = createSectionContinuationBanner(sectionHeader);
          if (contSec) {
            const ch = measureHeight(contSec);
            appendToCurrentPage(contSec, ch);
          }
        } else if (pendingSectionHeader) {
          const ph = measureHeight(pendingSectionHeader);
          appendToCurrentPage(pendingSectionHeader, ph);
        }

        const current = pages[pages.length - 1];
        const gapBeforeTable = current.length > 0 ? BLOCK_GAP : 0;
        const availableForTable = Math.max(
          theadHeight + rowHeights[rowIdx] + 8,
          getCurrentLimit() - currentBodyHeight - gapBeforeTable
        );

        const chunkRows: HTMLElement[] = [];
        let accH = theadHeight + 4; // 4px safety for borders

        while (rowIdx < rows.length) {
          const rh = rowHeights[rowIdx];
          if (chunkRows.length > 0 && accH + rh > availableForTable) {
            break;
          }
          chunkRows.push(rows[rowIdx]);
          accH += rh;
          rowIdx++;
        }

        const chunkNode = makeTableShell(chunkRows);
        const chunkMeasured = measureHeight(chunkNode);
        appendToCurrentPage(chunkNode, chunkMeasured);
        isFirstChunk = false;
      }

      return false;
    };

    // Walk direct children between letterhead and footer
    const topChildren = Array.from(sourceElement.children) as HTMLElement[];

    for (const child of topChildren) {
      if (child.hasAttribute('data-png-letterhead') || child.hasAttribute('data-png-footer')) {
        continue;
      }

      if (child.hasAttribute('data-png-section')) {
        const sectionHeaderSource = child.querySelector('[data-png-section-header]') as HTMLElement | null;
        let pendingSectionHeader = sectionHeaderSource
          ? (sectionHeaderSource.cloneNode(true) as HTMLElement)
          : null;

        const secChildren = Array.from(child.children) as HTMLElement[];

        for (const secChild of secChildren) {
          if (secChild.hasAttribute('data-png-section-header')) {
            continue;
          }

          if (secChild.hasAttribute('data-png-card-list')) {
            const cards = Array.from(secChild.children) as HTMLElement[];
            for (let cIdx = 0; cIdx < cards.length; cIdx++) {
              const cardClone = cards[cIdx].cloneNode(true) as HTMLElement;
              if (pendingSectionHeader) {
                const pair = document.createElement('div');
                pair.className = 'flex flex-col gap-2';
                pair.appendChild(pendingSectionHeader);
                pair.appendChild(cardClone);
                placeAtomicNode(pair, null);
                pendingSectionHeader = null;
              } else {
                placeAtomicNode(cardClone, sectionHeaderSource);
              }
            }
          } else if (secChild.hasAttribute('data-png-table-wrap')) {
            placeTableWrap(secChild, sectionHeaderSource, pendingSectionHeader);
            pendingSectionHeader = null;
          } else {
            const blockClone = secChild.cloneNode(true) as HTMLElement;
            if (pendingSectionHeader) {
              const pair = document.createElement('div');
              pair.className = 'flex flex-col gap-2';
              pair.appendChild(pendingSectionHeader);
              pair.appendChild(blockClone);
              placeAtomicNode(pair, null);
              pendingSectionHeader = null;
            } else {
              placeAtomicNode(blockClone, sectionHeaderSource);
            }
          }
        }
      } else {
        const clone = child.cloneNode(true) as HTMLElement;
        placeAtomicNode(clone, null);
      }
    }

    // Drop trailing empty page if any
    if (pages.length > 1 && pages[pages.length - 1].length === 0) {
      pages.pop();
    }

    const totalPages = pages.length;
    const renderedImages: RenderedPageImage[] = [];

    measureBox.innerHTML = '';

    // Assemble & render each page sequentially
    for (let i = 0; i < totalPages; i++) {
      const pageNum = i + 1;
      onProgress?.(pageNum, totalPages);

      const pageShell = createPageShell(pageWidth);

      if (i === 0 && letterheadSource) {
        const lh = letterheadSource.cloneNode(true) as HTMLElement;
        decorateLetterheadPageBadge(lh, pageNum, totalPages);
        pageShell.appendChild(lh);
      } else {
        pageShell.appendChild(
          createContinuationHeader(documentTitle, periodSummaryText, pageNum, totalPages)
        );
      }

      pages[i].forEach((block) => pageShell.appendChild(block));

      if (footerSource) {
        const ft = footerSource.cloneNode(true) as HTMLElement;
        ft.style.marginTop = 'auto';
        decorateFooterPageNumber(ft, pageNum, totalPages);
        pageShell.appendChild(ft);
      }

      stagingRoot.innerHTML = '';
      stagingRoot.appendChild(pageShell);
      await waitFrames(2);

      const renderHeight = Math.ceil(pageShell.scrollHeight);
      const dataUrl = await toPng(pageShell, {
        backgroundColor: '#ffffff',
        pixelRatio,
        width: pageWidth,
        height: renderHeight,
        cacheBust: true,
        skipFonts: true,
        style: {
          margin: '0',
          boxShadow: 'none',
          borderRadius: '0',
        },
      });

      renderedImages.push({
        dataUrl,
        width: pageWidth,
        height: renderHeight,
      });
    }

    return renderedImages;
  } finally {
    if (stagingRoot.parentNode) {
      stagingRoot.parentNode.removeChild(stagingRoot);
    }
  }
}

export async function exportReportAsPagedPngs(
  options: PagedPngExportOptions
): Promise<PagedPngExportResult> {
  const renderedImages = await renderReportPageImages(options);
  const totalPages = renderedImages.length;
  const fileNames: string[] = [];

  for (let i = 0; i < totalPages; i++) {
    const pageNum = i + 1;
    const fileName =
      totalPages === 1
        ? `${options.fileBaseName}.png`
        : `${options.fileBaseName}_Hal_${pageNum}_dari_${totalPages}.png`;
    fileNames.push(fileName);

    const link = document.createElement('a');
    link.download = fileName;
    link.href = renderedImages[i].dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (i < totalPages - 1) {
      await delay(350);
    }
  }

  return { pageCount: totalPages, fileNames };
}

export async function exportReportAsPagedPdf(
  options: PagedPdfExportOptions
): Promise<PagedPdfExportResult> {
  const orientation = options.orientation ?? 'portrait';
  const renderedImages = await renderReportPageImages(options);
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = doc.internal.pageSize.getWidth();
  const pageHeightMm = doc.internal.pageSize.getHeight();
  const marginMm = 4;
  const maxDrawWidth = pageWidthMm - marginMm * 2;
  const maxDrawHeight = pageHeightMm - marginMm * 2;

  renderedImages.forEach((img, idx) => {
    if (idx > 0) {
      doc.addPage('a4', orientation);
    }
    const aspectRatio = img.height / Math.max(1, img.width);
    let drawW = maxDrawWidth;
    let drawH = drawW * aspectRatio;

    if (drawH > maxDrawHeight) {
      drawH = maxDrawHeight;
      drawW = drawH / aspectRatio;
    }

    const offsetX = (pageWidthMm - drawW) / 2;
    const offsetY = marginMm;
    doc.addImage(img.dataUrl, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');
  });

  const fileName = `${options.fileBaseName}.pdf`;
  doc.save(fileName);

  return {
    pageCount: renderedImages.length,
    fileName,
  };
}

