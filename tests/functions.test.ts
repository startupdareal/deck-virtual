import { describe, expect, it } from 'vitest';
import { audioFunction } from '../src/functions/audio';
import { playlistFunction } from '../src/functions/playlist';
import { openUrlFunction } from '../src/functions/openUrl';
import { openPathFunction } from '../src/functions/openPath';
import { sendKeysFunction, NO_ACCESSIBILITY_MESSAGE } from '../src/functions/sendKeys';
import { stopAllFunction } from '../src/functions/stopAll';
import { ctxWith, fakeAudio, fakeHost } from './helpers';

describe('Tocar áudio', () => {
  const ok = { source: 'local' as const, path: 'C:/Sons/aplausos.mp3', epidemic: null, volume: 0.9, loop: false };

  it('valida arquivo e volume', () => {
    expect(audioFunction.validate(ok)).toBeNull();
    expect(audioFunction.validate({ ...ok, path: 'C:/Sons/APLAUSOS.WAV' })).toBeNull();
    expect(audioFunction.validate({ ...ok, path: '' })).toMatch(/ainda não tem arquivo/);
    expect(audioFunction.validate({ ...ok, path: 'C:/Sons/musica.ogg' })).toBe('Escolha um arquivo .mp3 ou .wav.');
    expect(audioFunction.validate({ ...ok, volume: 1.5 })).toMatch(/volume/i);
    expect(audioFunction.validate({ ...ok, volume: -0.1 })).toMatch(/volume/i);
    expect(audioFunction.validate({ ...ok, volume: 0 })).toBeNull();
  });

  it('rótulo automático: nome sem extensão, cortado em 24 caracteres', () => {
    expect(audioFunction.suggestLabel!({ ...ok, path: 'C:\\Sons\\Vinheta de abertura.mp3' })).toBe('Vinheta de abertura');
    const long = audioFunction.suggestLabel!({ ...ok, path: '/sons/um nome de arquivo realmente muito comprido.wav' });
    expect(long).toHaveLength(24);
    expect(audioFunction.suggestLabel!({ ...ok, path: '' })).toBeNull();
  });

  it('toca o arquivo quando ele existe', async () => {
    const audio = fakeAudio();
    const ctx = ctxWith(fakeHost({ [ok.path]: 1000 }), audio);
    await audioFunction.run({ fn: 'audio', options: ok }, ctx);
    expect(audio.start).toHaveBeenCalledWith('b1:0', [ok.path], { volume: 0.9, loop: false });
    expect(audioFunction.isActive!({ fn: 'audio', options: ok }, ctx)).toBe(true);
    audioFunction.stop!({ fn: 'audio', options: ok }, ctx);
    expect(audioFunction.isActive!({ fn: 'audio', options: ok }, ctx)).toBe(false);
  });

  it('não toca e mostra o caminho quando o arquivo sumiu', async () => {
    const audio = fakeAudio();
    const ctx = ctxWith(fakeHost({}), audio);
    await expect(audioFunction.run({ fn: 'audio', options: ok }, ctx)).rejects.toThrow(`Arquivo não encontrado: ${ok.path}`);
    expect(audio.start).not.toHaveBeenCalled();
    const issue = await audioFunction.check!({ fn: 'audio', options: ok }, ctx);
    expect(issue?.short).toBe('Arquivo não encontrado');
    expect(issue?.action?.label).toBe('Escolher outro arquivo');
  });

  it('pré-carrega só arquivos menores que 10 MB', async () => {
    const small = fakeAudio();
    await audioFunction.prepare!({ fn: 'audio', options: ok }, ctxWith(fakeHost({ [ok.path]: 5 * 1048576 }), small));
    expect(small.preload).toHaveBeenCalled();
    const big = fakeAudio();
    await audioFunction.prepare!({ fn: 'audio', options: ok }, ctxWith(fakeHost({ [ok.path]: 20 * 1048576 }), big));
    expect(big.preload).not.toHaveBeenCalled();
  });
});

describe('Playlist', () => {
  const base = { items: ['/a/1.mp3', '/a/2.wav'], volume: 0.5, shuffle: false, repeat: false };

  it('valida a lista', () => {
    expect(playlistFunction.validate(base)).toBeNull();
    expect(playlistFunction.validate({ ...base, items: [] })).toMatch(/pelo menos um/);
    expect(playlistFunction.validate({ ...base, items: ['/a/1.flac'] })).toBe('Escolha um arquivo .mp3 ou .wav.');
  });

  it('toca só os itens que existem, em ordem', async () => {
    const audio = fakeAudio();
    await playlistFunction.run({ fn: 'playlist', options: base }, ctxWith(fakeHost({ '/a/2.wav': 10 }), audio));
    expect(audio.start).toHaveBeenCalledWith('b1:0', ['/a/2.wav'], { volume: 0.5, loop: false, shuffle: false });
  });

  it('erro quando nenhum item existe; check oferece remover os ausentes', async () => {
    const ctx = ctxWith(fakeHost({ '/a/1.mp3': 1 }));
    await expect(
      playlistFunction.run({ fn: 'playlist', options: { ...base, items: ['/x.mp3'] } }, ctx),
    ).rejects.toThrow(/Nenhum arquivo/);
    const issue = await playlistFunction.check!({ fn: 'playlist', options: base }, ctx);
    expect(issue?.short).toBe('Arquivo não encontrado');
    expect(await issue!.action!.run(ctx)).toEqual({ items: ['/a/1.mp3'] });
  });
});

describe('Abrir site', () => {
  const msg = 'Digite um endereço que comece com http:// ou https://.';

  it.each([
    ['https://livepix.gg/ana', null],
    ['http://localhost:8080', null],
    ['HTTPS://Exemplo.com', null],
    ['www.exemplo.com', msg],
    ['exemplo.com', msg],
    ['ftp://exemplo.com', msg],
    ['file:///C:/Windows/system32', msg],
    ['javascript:alert(1)', msg],
    ['https://', msg],
    ['', msg],
  ])('%s', (url, expected) => {
    expect(openUrlFunction.validate({ url })).toBe(expected);
  });

  it('abre pelo host e sugere o domínio como rótulo', async () => {
    const host = fakeHost();
    await openUrlFunction.run({ fn: 'openUrl', options: { url: ' https://www.exemplo.com/doar ' } }, ctxWith(host));
    expect(host.openUrl).toHaveBeenCalledWith('https://www.exemplo.com/doar');
    expect(openUrlFunction.suggestLabel!({ url: 'https://www.exemplo.com/doar' })).toBe('exemplo.com');
  });
});

describe('Abrir programa ou arquivo', () => {
  it('valida e mostra o erro com o caminho quando não existe', async () => {
    expect(openPathFunction.validate({ path: '' })).toMatch(/Escolha/);
    expect(openPathFunction.validate({ path: 'C:/Apps/obs.exe' })).toBeNull();
    const host = fakeHost();
    await expect(openPathFunction.run({ fn: 'openPath', options: { path: 'C:/Apps/obs.exe' } }, ctxWith(host))).rejects.toThrow(
      'Programa ou arquivo não encontrado: C:/Apps/obs.exe',
    );
    expect(host.openPath).not.toHaveBeenCalled();
  });

  it('abre quando existe e sugere o nome sem .exe', async () => {
    const host = fakeHost({ 'C:/Apps/obs64.exe': 1 });
    await openPathFunction.run({ fn: 'openPath', options: { path: 'C:/Apps/obs64.exe' } }, ctxWith(host));
    expect(host.openPath).toHaveBeenCalledWith('C:/Apps/obs64.exe');
    expect(openPathFunction.suggestLabel!({ path: 'C:\\Apps\\obs64.exe' })).toBe('obs64');
  });
});

describe('Enviar atalho de teclado', () => {
  it('valida a combinação', () => {
    expect(sendKeysFunction.validate({ combo: 'Ctrl+Shift+M' })).toBeNull();
    expect(sendKeysFunction.validate({ combo: 'F13' })).toBeNull();
    expect(sendKeysFunction.validate({ combo: '' })).toMatch(/Grave/);
    expect(sendKeysFunction.validate({ combo: 'Ctrl+Banana' })).toMatch(/inválido/);
    expect(sendKeysFunction.validate({ combo: 'Ctrl+Ctrl+M' })).toMatch(/inválido/);
  });

  it('envia pelo host', async () => {
    const host = fakeHost();
    await sendKeysFunction.run({ fn: 'sendKeys', options: { combo: 'Ctrl+Shift+M' } }, ctxWith(host));
    expect(host.sendKeys).toHaveBeenCalledWith('Ctrl+Shift+M');
  });

  it('no macOS sem Acessibilidade: não envia, avisa e oferece abrir a permissão', async () => {
    const host = fakeHost({}, 'darwin');
    (host.isAccessibilityTrusted as any).mockResolvedValue(false);
    const ctx = ctxWith(host);
    await expect(sendKeysFunction.run({ fn: 'sendKeys', options: { combo: 'Cmd+M' } }, ctx)).rejects.toThrow(NO_ACCESSIBILITY_MESSAGE);
    expect(host.sendKeys).not.toHaveBeenCalled();
    const issue = await sendKeysFunction.check!({ fn: 'sendKeys', options: { combo: 'Cmd+M' } }, ctx);
    await issue!.action!.run(ctx);
    expect(host.openAccessibilitySettings).toHaveBeenCalled();
  });

  it('no Windows não há aviso de permissão', async () => {
    expect(await sendKeysFunction.check!({ fn: 'sendKeys', options: { combo: 'Ctrl+M' } }, ctxWith(fakeHost()))).toBeNull();
  });
});

describe('Repetir a cada (PRD 0003): o que cada função declara', () => {
  it('Parar todos os sons não pode repetir; site, programa e atalho avisam; áudio e playlist não', () => {
    expect(stopAllFunction.noRepeat).toBe('Indisponível para Parar todos os sons.');
    expect(openUrlFunction.repeatWarning).toBe('abrir uma aba');
    expect(openPathFunction.repeatWarning).toBe('abrir o programa');
    expect(sendKeysFunction.repeatWarning).toBe('enviar o atalho para o programa em foco');
    expect(audioFunction.noRepeat ?? audioFunction.repeatWarning).toBeUndefined();
    expect(playlistFunction.noRepeat ?? playlistFunction.repeatWarning).toBeUndefined();
  });

  it('no app, Parar todos os sons faz o mesmo que o botão Parar tudo (pausa as repetições também)', async () => {
    const audio = fakeAudio();
    let everything = 0;
    await stopAllFunction.run({ fn: 'stopAll', options: {} }, { ...ctxWith(fakeHost(), audio), stopEverything: () => everything++ });
    expect(everything).toBe(1);
    expect(audio.stopAll).not.toHaveBeenCalled();
  });
});

describe('Parar todos os sons', () => {
  it('não tem campos, é sempre válida e para tudo', async () => {
    expect(stopAllFunction.fields).toEqual([]);
    expect(stopAllFunction.validate({})).toBeNull();
    const audio = fakeAudio();
    audio.active.add('b1:1');
    await stopAllFunction.run({ fn: 'stopAll', options: {} }, ctxWith(fakeHost(), audio));
    expect(audio.stopAll).toHaveBeenCalled();
    expect(audio.active.size).toBe(0);
  });
});
