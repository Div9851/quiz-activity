// 問題文を段階的に表示するカスタムフック

import { useState, useEffect } from "react";

type UseProgressiveTextProps = {
  fullText: string;
  startTime: number; // Unix timestamp (ms)
  charInterval: number; // 1文字あたりの表示間隔（ms）
  isActive: boolean; // 表示を開始するかどうか
};

export function useProgressiveText({
  fullText,
  startTime,
  charInterval,
  isActive,
}: UseProgressiveTextProps) {
  const [displayedText, setDisplayedText] = useState("");

  useEffect(() => {
    if (!isActive || !fullText) {
      setDisplayedText(fullText);
      return;
    }

    // 現在時刻を基準に何文字表示するべきか計算
    const updateDisplayedText = () => {
      const now = Date.now();
      const elapsed = now - startTime;

      if (elapsed < 0) {
        // まだ開始時刻に達していない
        setDisplayedText("");
        return;
      }

      // 経過時間から表示する文字数を計算
      const charsToShow = Math.floor(elapsed / charInterval) + 1;

      if (charsToShow >= fullText.length) {
        // 全て表示完了
        setDisplayedText(fullText);
      } else {
        setDisplayedText(fullText.substring(0, charsToShow));
      }
    };

    // 初回実行
    updateDisplayedText();

    // charInterval毎に更新
    const intervalId = setInterval(updateDisplayedText, charInterval);

    return () => {
      clearInterval(intervalId);
    };
  }, [fullText, startTime, charInterval, isActive]);

  // 完全に表示されたかどうか
  const isComplete = displayedText === fullText;

  return { displayedText, isComplete };
}
