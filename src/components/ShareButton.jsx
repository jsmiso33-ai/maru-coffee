import { useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { Button } from './ui.jsx';

// 휴대폰은 공유 창(카카오톡 등), 공유 창이 없는 브라우저는 링크 복사
export default function ShareButton({ url, text, children = '링크 공유', ...rest }) {
  const [status, setStatus] = useState('idle'); // idle | copied | manual

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ text, url });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return; // 공유 창을 그냥 닫음
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
      setTimeout(() => setStatus('idle'), 2000);
    } catch {
      setStatus('manual');
    }
  };

  return (
    <>
      <Button onClick={share} {...rest}>
        {status === 'copied' ? <><Check size={17} /> 링크를 복사했어요</> : <><Share2 size={17} /> {children}</>}
      </Button>
      <span role="status" className="sr-only">{status === 'copied' ? '링크를 복사했어요' : ''}</span>
      {status === 'manual' && (
        <input aria-label="공유할 주소" readOnly value={url} onFocus={(e) => e.target.select()} className="field basis-full" />
      )}
    </>
  );
}
