import { useEffect, useState } from 'react';
import { Headphones, LoaderCircle, LocateFixed, Pause, Play, SkipBack, SkipForward, Square, Volume2 } from 'lucide-react';
import type { Book } from './types';
import { duration } from './types';
import { Modal } from './ui';
import { isNative } from './platform';
import { defaultSpeechConfig, ReadAloud, useNarration } from './narration';
import type { SpeechState } from './narration';

export function NarrationPanel({ book, start, onClose, onLocate }: {
  book: Book; start: { chapter: number; offset: number }; onClose: () => void;
  onLocate: (state: SpeechState) => void;
}) {
  const speech = useNarration();
  const [config, setConfig] = useState(defaultSpeechConfig);
  const [apiKey, setApiKey] = useState('');
  const [voices, setVoices] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(!isNative);
  const sameBook = speech.bookId === book.id;
  const active = sameBook && ['loading', 'playing'].includes(speech.status);
  useEffect(() => {
    if (!isNative) return;
    let mounted = true;
    void ReadAloud.getConfig().then(value => { if (mounted) { setConfig({ ...defaultSpeechConfig, ...value }); setReady(true); } })
      .catch(() => { if (mounted) setError('听书设置未能读取，请关闭后重试。'); });
    void ReadAloud.getVoices().then(value => { if (mounted) setVoices(value.voices ?? []); }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const perform = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(''); setNote('');
    try { await task(); } catch (reason) { setError(reason instanceof Error ? reason.message : '操作未能完成，请重试。'); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (config.provider === 'azure' && !config.keySet && !apiKey.trim()) throw new Error('请先填写在线服务访问密钥，或选择系统离线朗读。');
    const saved = await ReadAloud.saveConfig({ ...config, apiKey });
    setConfig(saved); setApiKey('');
  };
  const command = (action: string) => perform(() => ReadAloud.command({ action }));
  return <Modal title="把故事，听进心里" subtitle={`${book.title} · 听书`} onClose={onClose} className="narration-modal">
    <div className="narration-heading"><Headphones size={28} strokeWidth={1.3} /><div><strong>{sameBook ? speech.chapterTitle || book.chapters[speech.chapter]?.title : book.chapters[start.chapter]?.title}</strong><span>{sameBook ? speech.status === 'playing' ? '正在朗读' : speech.status === 'loading' ? '正在准备声音…' : speech.status === 'completed' ? '本书已听完' : '等待你按下播放' : '从眼前这一页，开始听故事'}{sameBook && speech.seconds > 0 ? ` · 本书已听 ${duration(speech.seconds, true)}` : ''}</span></div></div>
    {sameBook && speech.text && <div className="narration-transcript"><p>{speech.text}</p><button className="text-link" onClick={() => onLocate(speech)}><LocateFixed size={15} />定位这段文字</button></div>}
    {!sameBook && speech.bookId && ['playing', 'loading'].includes(speech.status) && <p className="narration-note">正在听《{speech.title}》，开始本书会切换到这本书。</p>}
    <div className="narration-options"><span className="narration-label">选择声音</span><div className="narration-provider" role="group" aria-label="朗读来源"><button aria-pressed={config.provider === 'local'} onClick={() => setConfig({ ...config, provider: 'local' })}><Volume2 size={17} />系统离线朗读<small>使用手机本地中文语音</small></button><button aria-pressed={config.provider === 'azure'} onClick={() => setConfig({ ...config, provider: 'azure' })}><Headphones size={17} />在线自然音色<small>配置语音服务后使用</small></button></div>
      {config.provider === 'local' ? <><label className="narration-field">离线音色<select aria-label="离线音色" value={config.localVoice} onChange={event => setConfig({ ...config, localVoice: event.target.value })}><option value="">自动选择可用中文音色</option>{voices.map(voice => <option key={voice.id} value={voice.id}>{voice.name}</option>)}</select></label><p className="narration-note">仅使用已安装的中文离线音色。没有声音时，请先安装中文语音包。<button className="text-link" disabled={!isNative || busy} onClick={() => void perform(() => ReadAloud.openVoiceSettings())}>打开系统语音设置</button></p></> : <div className="narration-cloud"><label className="narration-field">自然音色<select aria-label="在线音色" value={config.voice} onChange={event => setConfig({ ...config, voice: event.target.value })}><option value="zh-CN-XiaoxiaoNeural">晓晓 · 女声</option><option value="zh-CN-YunxiNeural">云希 · 男声</option><option value="zh-CN-XiaoyiNeural">晓伊 · 女声</option><option value="zh-CN-YunyangNeural">云扬 · 男声</option></select></label><label className="narration-field">微软 Azure 服务地区<input aria-label="语音服务地区" autoCapitalize="none" spellCheck={false} placeholder="例如 eastasia" value={config.region} onChange={event => setConfig({ ...config, region: event.target.value })} /></label><label className="narration-field">访问密钥{config.keySet && <small>已安全保存，留空可继续使用</small>}<input type="password" autoComplete="new-password" aria-label="语音服务访问密钥" placeholder={config.keySet ? '留空保留原密钥' : '填入你的语音服务密钥'} value={apiKey} onChange={event => setApiKey(event.target.value)} /></label><p className="narration-note">需自行开通微软 Azure 语音服务。选择在线朗读后，待朗读的文字会发送给该服务，并可能按其规则产生费用。密钥仅加密保存在本机。</p>{config.keySet && <button className="text-link" disabled={!isNative || busy} onClick={() => void perform(async () => { await ReadAloud.command({ action: 'pause' }); setConfig(await ReadAloud.saveConfig({ ...config, provider: 'local', clearKey: true })); setApiKey(''); setNote('已移除在线密钥，并切回离线朗读。'); })}>移除在线密钥</button>}</div>}
      <label className="narration-field narration-rate">朗读速度 <strong>{config.rate.toFixed(2).replace(/0$/, '')} 倍</strong><input aria-label="朗读速度" type="range" min="0.5" max="2" step="0.05" value={config.rate} onChange={event => setConfig({ ...config, rate: Number(event.target.value) })} /></label>
    </div>
    {sameBook && speech.message && <p role="status" className="narration-note">{speech.message}</p>}
    {error && <p role="alert" className="narration-error">{error}</p>}{note && <p role="status" className="narration-note">{note}</p>}
    <div className="narration-actions"><button className="primary-button" disabled={!isNative || !ready || busy} onClick={() => void perform(async () => { if (active) await ReadAloud.command({ action: 'pause' }); else { await save(); await ReadAloud.command(sameBook && speech.status !== 'completed' ? { action: 'resume' } : { action: 'start', bookId: book.id, ...start }); } })}>{busy ? <LoaderCircle size={17} className="spin" /> : active ? <Pause size={17} /> : <Play size={17} />}{active ? '暂停朗读' : sameBook && speech.status !== 'completed' ? '继续上次听书' : '从当前页开始听'}</button><button className="secondary-button" disabled={!isNative || !ready || busy} onClick={() => void perform(async () => { await save(); await ReadAloud.command({ action: 'start', bookId: book.id, ...start }); })}>从当前页重听</button></div>
    {sameBook && speech.status !== 'idle' && <div className="narration-transport"><button className="text-link" disabled={busy} onClick={() => void command('previous')}><SkipBack size={16} />上一章</button><button className="text-link" disabled={busy} onClick={() => void command('stop')}><Square size={14} />停止听书</button><button className="text-link" disabled={busy} onClick={() => void command('next')}>下一章<SkipForward size={16} /></button></div>}
    <div className="narration-save"><button className="text-link" disabled={!isNative || !ready || busy} onClick={() => void perform(async () => { await save(); if (active) await ReadAloud.command({ action: 'apply' }); setNote('声音与语速已保存。'); })}>保存声音设置</button><label>定时关闭<select aria-label="听书定时关闭" disabled={!isNative || !sameBook || !active || busy} value={speech.sleepMinutes > 0 ? (speech.sleepMinutes <= 15 ? 15 : speech.sleepMinutes <= 30 ? 30 : 60) : 0} onChange={event => void perform(() => ReadAloud.command({ action: 'sleep', minutes: Number(event.target.value) }))}><option value="0">不定时</option><option value="15">15 分钟</option><option value="30">30 分钟</option><option value="60">60 分钟</option></select></label></div>
    <p className="narration-footnote">{isNative ? '支持锁屏与后台播放，通知栏可暂停或继续。暂停后从当前句子起继续；听书时长单独记录。' : '听书需要安装安卓版本；此网页可预览设置面板。'}</p>
  </Modal>;
}

export function NarrationMiniPlayer({ onOpen }: { onOpen: (bookId: string) => void }) {
  const speech = useNarration();
  const [error, setError] = useState('');
  if (!isNative || !speech.bookId || ['idle', 'completed'].includes(speech.status)) return null;
  const active = ['loading', 'playing'].includes(speech.status);
  return <aside className="narration-mini" aria-label="听书播放器"><Headphones size={20} /><button className="narration-mini-title" onClick={() => onOpen(speech.bookId)}><strong>{speech.title}</strong><span>{error || speech.message || `${speech.chapterTitle} · ${active ? '正在听' : '已暂停'}`}</span></button><button className="icon-button" aria-label={active ? '暂停听书' : '继续听书'} onClick={() => { void ReadAloud.command({ action: active ? 'pause' : 'resume' }).catch(() => setError('请回到阅读页重试')); }}>{active ? <Pause size={19} /> : <Play size={19} />}</button><button className="icon-button" aria-label="停止听书" onClick={() => { void ReadAloud.command({ action: 'stop' }).catch(() => setError('停止失败，请重试')); }}><Square size={16} /></button></aside>;
}
