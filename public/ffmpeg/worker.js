/// <reference no-default-lib="true" />
/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { CORE_JSPI_URL, CORE_URL, FFMessageType } from "./const.js";
import { ERROR_UNKNOWN_MESSAGE_TYPE, ERROR_NOT_LOADED, ERROR_IMPORT_FAILURE, ERROR_POOL_SIZE, wasmLoadError, } from "./errors.js";
import { supportsJSPI } from "./utils.js";
let ffmpeg;
// Set while a load() is in flight or done; see load().
let loading = null;
// Loads the core script into self.createFFmpegCore and returns its final URL.
const importCore = async (url) => {
    try {
        // when web worker type is `classic`.
        importScripts(url);
        return url;
    }
    catch (importScriptsError) {
        try {
            // A UMD core fails to parse as an ES module; retry any /umd/ URL under
            // /esm/.
            if (url.includes("/umd/"))
                url = url.replace('/umd/', '/esm/');
            // when web worker type is `module`.
            self.createFFmpegCore = (await import(
            /* @vite-ignore */ /* turbopackIgnore: true */ url)).default;
            if (!self.createFFmpegCore) {
                throw ERROR_IMPORT_FAILURE;
            }
            return url;
        }
        catch (importError) {
            // Either failure can be the real one: importScripts() for a bad URL in
            // a classic worker, import() in a module worker. The caller only sees
            // the message, so it names both.
            throw new Error(`${ERROR_IMPORT_FAILURE.message}: importScripts(): ${importScriptsError.message}; import(): ${importError.message}`, { cause: importError });
        }
    }
};
// The JSPI core is faster than the Asyncify core, so it is the default where
// the runtime supports it. If it fails to load (for example its release is not
// on the CDN yet), the Asyncify core loads instead.
const importDefaultCore = () => supportsJSPI()
    ? importCore(CORE_JSPI_URL).catch(() => importCore(CORE_URL))
    : importCore(CORE_URL);
const doLoad = async ({ coreURL: _coreURL, wasmURL: _wasmURL, pthreadPoolSize, }) => {
    if (pthreadPoolSize !== undefined &&
        !(Number.isInteger(pthreadPoolSize) && pthreadPoolSize >= 1)) {
        throw ERROR_POOL_SIZE;
    }
    const coreURL = _coreURL ? await importCore(_coreURL) : await importDefaultCore();
    const wasmURL = _wasmURL ? _wasmURL : coreURL.replace(/.js$/g, ".wasm");
    const createFFmpegCore = self.createFFmpegCore;
    if (!createFFmpegCore)
        throw ERROR_IMPORT_FAILURE;
    try {
        ffmpeg = await createFFmpegCore({
            // Fix `Overload resolution failed.` when using multi-threaded ffmpeg-core.
            // Encoded wasmURL in the URL as a hack to fix locateFile issue.
            mainScriptUrlOrBlob: `${coreURL}#${btoa(JSON.stringify({ wasmURL }))}`,
            pthreadPoolSize,
        });
    }
    catch (e) {
        throw wasmLoadError(wasmURL, e);
    }
    ffmpeg.setLogger((data) => self.postMessage({ type: FFMessageType.LOG, data }));
    ffmpeg.setProgress((data) => self.postMessage({
        type: FFMessageType.PROGRESS,
        data,
    }));
};
// Only the call that starts the load reports true. Later calls wait for it
// and report false, so a second load() never creates a second core. A failed
// load clears the slot so the next call can retry.
const load = async (config) => {
    if (loading) {
        await loading;
        return false;
    }
    loading = doLoad(config);
    try {
        await loading;
    }
    catch (e) {
        loading = null;
        throw e;
    }
    return true;
};
// The JSPI core returns a Promise from exec() and ffprobe(), and throws if a
// command starts while another runs.
let lastCommand = Promise.resolve();
const queueCommand = (run) => {
    const next = lastCommand.then(run, run);
    lastCommand = next.catch(() => { });
    return next;
};
const exec = ({ args, timeout = -1, abortFlag, }) => queueCommand(async () => {
    ffmpeg.setTimeout(timeout);
    if (abortFlag)
        ffmpeg.setAbortFlag(abortFlag);
    try {
        await ffmpeg.exec(...args);
        return ffmpeg.ret;
    }
    finally {
        ffmpeg.reset();
    }
});
const ffprobe = ({ args, timeout = -1, }) => queueCommand(async () => {
    ffmpeg.setTimeout(timeout);
    try {
        await ffmpeg.ffprobe(...args);
        return ffmpeg.ret;
    }
    finally {
        ffmpeg.reset();
    }
});
const writeFile = ({ path, data }) => {
    ffmpeg.FS.writeFile(path, data);
    return true;
};
const open = ({ path, flags }) => ffmpeg.FS.open(path, flags).fd;
const read = ({ fd, length, position }) => {
    const stream = ffmpeg.FS.getStreamChecked(fd);
    // Allocate no more than the file holds, whatever length asks for.
    const left = ffmpeg.FS.fstat(fd).size - (position ?? stream.position);
    const buffer = new Uint8Array(Math.max(0, Math.min(length, left)));
    const count = ffmpeg.FS.read(stream, buffer, 0, buffer.length, position);
    return count === buffer.length ? buffer : buffer.slice(0, count);
};
const write = ({ fd, data, position }) => ffmpeg.FS.write(ffmpeg.FS.getStreamChecked(fd), data, 0, data.length, position);
const close = ({ fd }) => {
    ffmpeg.FS.close(ffmpeg.FS.getStreamChecked(fd));
    return true;
};
const readFile = ({ path, encoding }) => ffmpeg.FS.readFile(path, { encoding });
const deleteFile = ({ path }) => {
    ffmpeg.FS.unlink(path);
    return true;
};
const rename = ({ oldPath, newPath }) => {
    ffmpeg.FS.rename(oldPath, newPath);
    return true;
};
const createDir = ({ path }) => {
    ffmpeg.FS.mkdir(path);
    return true;
};
const listDir = ({ path }) => {
    const names = ffmpeg.FS.readdir(path);
    const nodes = [];
    for (const name of names) {
        const stat = ffmpeg.FS.stat(`${path}/${name}`);
        const isDir = ffmpeg.FS.isDir(stat.mode);
        nodes.push({ name, isDir });
    }
    return nodes;
};
const deleteDir = ({ path }) => {
    ffmpeg.FS.rmdir(path);
    return true;
};
const mount = ({ fsType, options, mountPoint }) => {
    const name = fsType;
    if (name !== "MEMFS" && name !== "WORKERFS")
        return false;
    // Cores built with emsdk before 6.0.13 only have FS.filesystems.
    const fs = ffmpeg[name] ?? ffmpeg.FS.filesystems?.[name];
    if (!fs)
        return false;
    ffmpeg.FS.mount(fs, options, mountPoint);
    return true;
};
const unmount = ({ mountPoint }) => {
    ffmpeg.FS.unmount(mountPoint);
    return true;
};
self.onmessage = async ({ data: { id, type, data: _data }, }) => {
    const trans = [];
    let data;
    try {
        if (type !== FFMessageType.LOAD && !ffmpeg)
            throw ERROR_NOT_LOADED;
        // KEEP THIS SWITCH IN SYNC WITH worker-node-entry.mts's: both must
        // handle the same set of FFMessageType cases.
        switch (type) {
            case FFMessageType.LOAD:
                data = await load(_data);
                break;
            case FFMessageType.EXEC:
                data = await exec(_data);
                break;
            case FFMessageType.FFPROBE:
                data = await ffprobe(_data);
                break;
            case FFMessageType.OPEN:
                data = open(_data);
                break;
            case FFMessageType.READ:
                data = read(_data);
                break;
            case FFMessageType.WRITE:
                data = write(_data);
                break;
            case FFMessageType.CLOSE:
                data = close(_data);
                break;
            case FFMessageType.WRITE_FILE:
                data = writeFile(_data);
                break;
            case FFMessageType.READ_FILE:
                data = readFile(_data);
                break;
            case FFMessageType.DELETE_FILE:
                data = deleteFile(_data);
                break;
            case FFMessageType.RENAME:
                data = rename(_data);
                break;
            case FFMessageType.CREATE_DIR:
                data = createDir(_data);
                break;
            case FFMessageType.LIST_DIR:
                data = listDir(_data);
                break;
            case FFMessageType.DELETE_DIR:
                data = deleteDir(_data);
                break;
            case FFMessageType.MOUNT:
                data = mount(_data);
                break;
            case FFMessageType.UNMOUNT:
                data = unmount(_data);
                break;
            default:
                throw ERROR_UNKNOWN_MESSAGE_TYPE;
        }
    }
    catch (e) {
        self.postMessage({
            id,
            type: FFMessageType.ERROR,
            data: e.toString(),
        });
        return;
    }
    if (data instanceof Uint8Array) {
        trans.push(data.buffer);
    }
    self.postMessage({ id, type, data }, trans);
};
