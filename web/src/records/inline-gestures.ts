import type { KeyboardEvent } from "react";

/** 单击保留选字；触屏使用独立编辑按钮，不把快速连点当编辑。 */
export function inlineEditGestures(onOpen: () => void) {
  return {
    onDoubleClick: () => {
      if (window.matchMedia("(pointer: coarse)").matches) return;
      window.getSelection()?.removeAllRanges();
      onOpen();
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== "F2")) return;
      event.preventDefault();
      onOpen();
    },
  };
}
