// Zero-dependency JavaScript wrapper for terrio_crs.wasm (built with Blood).
// Works in both modern browsers and Node.js 18+.

const encoder = new TextEncoder();

export async function loadTerrioCrs(source) {
  let result;
  if (typeof source === "string" || source instanceof URL) {
    const resp = await fetch(source);
    if (!resp.ok) {
      throw new Error(`Failed to fetch ${source}: ${resp.status} ${resp.statusText}`);
    }
    if (WebAssembly.instantiateStreaming) {
      try {
        result = await WebAssembly.instantiateStreaming(resp.clone(), {});
      } catch {
        result = await WebAssembly.instantiate(await resp.arrayBuffer(), {});
      }
    } else {
      result = await WebAssembly.instantiate(await resp.arrayBuffer(), {});
    }
  } else {
    result = await WebAssembly.instantiate(source, {});
  }

  const exports = result.instance.exports;
  if (typeof exports.__wasm_call_ctors === "function") {
    exports.__wasm_call_ctors();
  }

  const outBytes = 3 * 8;
  const outPtr = exports.blood_alloc(outBytes, 16) >>> 0;
  if (outPtr === 0) {
    throw new Error("blood_alloc failed for output buffer");
  }

  function readOut() {
    const view = new Float64Array(exports.memory.buffer, outPtr, 3);
    return { x: view[0], y: view[1], z: view[2] };
  }

  function writeUtf8(str) {
    const bytes = encoder.encode(str);
    if (bytes.length === 0) {
      return { ptr: 0, len: 0 };
    }
    const ptr = exports.blood_alloc(bytes.length, 16) >>> 0;
    if (ptr === 0) {
      throw new Error("blood_alloc failed for string buffer");
    }
    new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
    return { ptr, len: bytes.length };
  }

  function freeBuf(buf) {
    if (buf.ptr !== 0 && buf.len > 0) {
      exports.blood_free(buf.ptr, buf.len);
    }
  }

  return {
    /**
     * Transform a 2D or 3D point between two built-in EPSG codes.
     */
    transformEpsg(srcEpsg, dstEpsg, x, y, z = 0) {
      const rc = exports.terrio_crs_transform_epsg(
        srcEpsg >>> 0,
        dstEpsg >>> 0,
        Number(x),
        Number(y),
        Number(z),
        outPtr,
        3,
      );
      if (rc !== 0) {
        throw new Error(`transformEpsg(EPSG:${srcEpsg} -> EPSG:${dstEpsg}) failed (code ${rc})`);
      }
      return readOut();
    },

    /**
     * Transform a 2D or 3D point between two CRS specs (`EPSG:...`, `WGS84`, or `+proj=...`).
     */
    transformSpec(srcSpec, dstSpec, x, y, z = 0) {
      const srcBuf = writeUtf8(String(srcSpec));
      let dstBuf = { ptr: 0, len: 0 };
      try {
        dstBuf = writeUtf8(String(dstSpec));
        const rc = exports.terrio_crs_transform_spec(
          srcBuf.ptr,
          srcBuf.len,
          dstBuf.ptr,
          dstBuf.len,
          Number(x),
          Number(y),
          Number(z),
          outPtr,
          3,
        );
        if (rc !== 0) {
          throw new Error(`transformSpec(${srcSpec} -> ${dstSpec}) failed (code ${rc})`);
        }
        return readOut();
      } finally {
        freeBuf(dstBuf);
        freeBuf(srcBuf);
      }
    },

    dispose() {
      exports.blood_free(outPtr, outBytes);
    },
  };
}
