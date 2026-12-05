export interface LayoutVariant {
  width: number;
  theme: "light" | "dark";
  ok: boolean;
  problems: string[];
}

interface LayoutContext {
  doc: Document;
  win: Window;
  width: number;
}

export function checkFormLayout(
  doc: Document,
  win: Window,
  width = win.innerWidth,
  theme: "light" | "dark" = "light",
): LayoutVariant {
  const context = { doc, win, width };
  const problems = [
    ...checkHorizontalScroll(context),
    ...checkFieldBounds(context),
    ...checkFieldOverlap(context),
    ...checkTextClipping(context),
    ...checkMinimumControlHeight(context),
  ];

  return {
    width,
    theme,
    ok: problems.length === 0,
    problems: [...new Set(problems)],
  };
}

// ページ全体が viewport より横に広がっていないことを確かめる。
function checkHorizontalScroll({ doc, win }: LayoutContext): string[] {
  if (doc.documentElement.scrollWidth <= win.innerWidth) return [];
  return ["横スクロールが発生しています。"];
}

// すべての項目ブロックが viewport の左右端に収まることを確かめる。
function checkFieldBounds({ doc, win }: LayoutContext): string[] {
  const problems: string[] = [];
  const blocks = getFieldBlocks(doc);

  blocks.forEach(block => {
    const bounds = block.getBoundingClientRect();
    if (bounds.left < -1 || bounds.right > win.innerWidth + 1) {
      problems.push(`項目「${block.dataset.fieldKey}」が画面からはみ出しています。`);
    }
  });

  return problems;
}

// 項目ブロックの矩形が互いに交差していないことを確かめる。
function checkFieldOverlap({ doc }: LayoutContext): string[] {
  const blocks = getFieldBlocks(doc);
  const bounds = blocks.map(block => block.getBoundingClientRect());

  for (let first = 0; first < bounds.length; first++) {
    for (let second = first + 1; second < bounds.length; second++) {
      if (rectanglesOverlap(bounds[first], bounds[second])) {
        return ["項目同士が重なっています。"];
      }
    }
  }

  return [];
}

// ラベル・説明・エラー・選択肢の文字が要素内で切れていないことを確かめる。
function checkTextClipping({ doc }: LayoutContext): string[] {
  const elements = doc.querySelectorAll<HTMLElement>(
    ".field label, .field .help, .field .field-error, .field option",
  );
  const hasClippedText = [...elements].some(element => {
    return element.scrollWidth > element.clientWidth + 1;
  });

  if (hasClippedText) return ["文字が切れている項目があります。"];
  return [];
}

// 375px では入力欄・ボタンと checkbox/radio のタップ領域を40px以上にする。
function checkMinimumControlHeight({ doc, width }: LayoutContext): string[] {
  if (width !== 375) return [];

  const controls = doc.querySelectorAll<HTMLElement>(
    ".field input:not([type=checkbox]):not([type=radio]), "
      + ".field textarea, .field select, .app-form button",
  );
  const choiceLabels = doc.querySelectorAll<HTMLElement>(".field .choice");
  const shortControl = [...controls].some(control => {
    return control.getBoundingClientRect().height < 40;
  });
  const shortChoice = [...choiceLabels].some(label => {
    return label.getBoundingClientRect().height < 40;
  });

  if (shortControl || shortChoice) {
    return ["入力欄またはボタンの高さが40px未満です。"];
  }
  return [];
}

function getFieldBlocks(doc: Document): HTMLElement[] {
  return [...doc.querySelectorAll<HTMLElement>("[data-field-key]")];
}

function rectanglesOverlap(first: DOMRect, second: DOMRect): boolean {
  return first.left < second.right
    && first.right > second.left
    && first.top < second.bottom
    && first.bottom > second.top;
}
