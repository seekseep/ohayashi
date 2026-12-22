import { Alert, Button, ProgressBar } from '@heroui/react';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update as Found } from '@tauri-apps/plugin-updater';
import { useEffect, useState } from 'react';

const DAY = 24 * 60 * 60 * 1000;

/**
 * 新しい版のお知らせ。起動したときと、そのあと 1 日ごとに GitHub Releases の latest.json を見る。
 * 新しい版があれば上に出し、押すと入れ替えて開き直す（Windows はインストーラーが開き直す）
 */
export function Update() {
  const [found, setFound] = useState<Found | null>(null);
  const [progress, setProgress] = useState<number | null>(null); // null はまだ始めていない
  const [error, setError] = useState('');
  const [later, setLater] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV) return; // 開発中の版では調べない
    const look = () => void check().then(setFound, () => {}); // 調べられないとき（ネットがないなど）は黙っておく
    look();
    const timer = setInterval(look, DAY);
    return () => clearInterval(timer);
  }, []);

  if (!found || later) return null;
  const install = async () => {
    setError('');
    let total = 0;
    let got = 0;
    setProgress(0);
    try {
      await found.downloadAndInstall((e) => {
        if (e.event === 'Started') total = e.data.contentLength ?? 0;
        if (e.event === 'Progress') {
          got += e.data.chunkLength;
          setProgress(total ? Math.round((got / total) * 100) : 0);
        }
      });
      await relaunch();
    } catch (e) {
      setProgress(null);
      setError(`更新できませんでした：${String(e)}`);
    }
  };
  return (
    <Alert status={error ? 'danger' : 'accent'} className="flex-none rounded-none">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{error || `新しい版 ${found.version} があります`}</Alert.Title>
        {progress !== null ? (
          <ProgressBar aria-label="新しい版を取ってきています" value={progress} className="mt-2 max-w-80">
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        ) : (
          !error && <Alert.Description>いまの版は {found.currentVersion} です。更新すると、おはやしを開き直します。</Alert.Description>
        )}
      </Alert.Content>
      {progress === null && (
        <>
          <Button size="sm" onPress={() => void install()}>
            更新して開き直す
          </Button>
          <Button size="sm" variant="ghost" onPress={() => setLater(true)}>
            あとで
          </Button>
        </>
      )}
    </Alert>
  );
}
