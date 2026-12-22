// Browser-side inventory dump for implementation frames (ui-design-handoff skill).
// Copied into every package as tools/dump-inventory.js. Load it into the page that renders one frame, then call
//   dumpInventory(hooks)    // hooks = the parsed inventory/hooks.json of the package
// It returns one inventory entry in the canvas's own shape:
//   { frame, width, height, scrollW, clientW, overflow, els: [{ id, x, y, w, h, fs, fw, text, ...data attributes }] }
// Store it as impl/inventory.json["<family>.<state>"]; tools/compare-inventory.mjs compares it with the target.
//
//   Playwright: await page.addScriptTag({ path: "<package copy>/tools/dump-inventory.js" });
//               const entry = await page.evaluate((hooks) => window.dumpInventory(hooks), hooks);
//   Electron:   const entry = await webContents.executeJavaScript(`${source}\n;dumpInventory(${JSON.stringify(hooks)})`);
//
// hooks.root        selector of the capture root, the element whose box is the frame. It must match exactly one
//                   element, or the dump throws: a wrong root shifts every box. Omitted: document.body.
// hooks.convention  "testid-lower" (default): every [data-testid] is the spec ID in lower case
//                   "data-spec": the implementation carries data-spec="<ID>" itself
//                   "none": only hooks.map is used
// hooks.map         { "<SPEC-ID>": "<selector>" } for IDs the convention does not cover
//
// The text and overflow rules are the canvas dump's too (assets/canvas-starter.html, ?dump=1): change both together.
//   text      innerText, whitespace collapsed. A native control counts as the text it shows, which is what a
//             canvas mock draws in its place: a dropdown <select> its selected option, an <input> or <textarea>
//             its value or else its placeholder, a button <input> its value; checkbox, radio, range, color and
//             file inputs show none.
//   overflow  elements with a box that sticks out of the frame sideways, unless a clipping or scrolling ancestor
//             that itself fits cuts them off: a row inside a narrow scroller is not page overflow.
//   height    the root's box. While the page scroll is locked (overflow hidden on <html> or <body>, as a modal
//             dialog does), the viewport height instead: a modal frame is shot at viewport size.
(function () {
  var CONTROLS = "select, input, textarea";
  var SILENT = { hidden: 1, checkbox: 1, radio: 1, range: 1, color: 1, file: 1, image: 1 };
  var BUTTON = { button: 1, submit: 1, reset: 1 };

  // The text a native control shows, or null for any other element.
  function controlText(el) {
    if (el.tagName === "SELECT") {
      if (el.multiple || el.size > 1) return el.innerText || ""; // a list box shows every option
      var option = el.options[el.selectedIndex];
      return option ? option.label : "";
    }
    if (el.tagName === "TEXTAREA") return el.value || el.placeholder || "";
    if (el.tagName !== "INPUT") return null;
    if (SILENT[el.type]) return "";
    if (BUTTON[el.type]) return el.value;
    if (el.type === "password") return el.value ? el.value.replace(/./g, "•") : el.placeholder || "";
    return el.value || el.placeholder || "";
  }

  function transform(text, style) {
    if (style.textTransform === "uppercase") return text.toUpperCase();
    if (style.textTransform === "lowercase") return text.toLowerCase();
    if (style.textTransform === "capitalize") {
      return text.replace(/(^|\s)(\S)/g, function (match, space, letter) { return space + letter.toUpperCase(); });
    }
    return text;
  }

  // innerText rebuilt by hand around native controls. Block boxes become spaces, which get collapsed anyway.
  function walk(el) {
    var style = getComputedStyle(el);
    var out = "";
    el.childNodes.forEach(function (node) {
      if (node.nodeType === 3) {
        if (style.visibility === "visible") out += transform(node.data, style);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.tagName === "BR") {
        out += " ";
        return;
      }
      var cs = getComputedStyle(node);
      if (cs.display === "none") return;
      if (cs.display === "contents") {
        out += walk(node);
        return;
      }
      var part = cs.visibility !== "visible" && controlText(node) !== null ? "" : textOf(node);
      out += cs.display.indexOf("inline") === 0 ? part : " " + part + " ";
    });
    return out;
  }

  function textOf(el) {
    var own = controlText(el);
    if (own !== null) return own;
    return el.querySelector(CONTROLS) ? walk(el) : el.innerText || "";
  }

  function dumpInventory(hooks) {
    hooks = hooks || {};
    var root = document.body;
    if (hooks.root) {
      var roots = document.querySelectorAll(hooks.root);
      if (roots.length !== 1) {
        throw new Error(
          "dumpInventory: root " + hooks.root + " matches " + roots.length + " elements. " +
            "Set root in inventory/hooks.json to a selector for the one element whose box is the frame.",
        );
      }
      root = roots[0];
    }
    var fr = root.getBoundingClientRect();
    var convention = hooks.convention || "testid-lower";
    var found = [];
    var scope = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
    scope.forEach(function (el) {
      if (convention === "testid-lower" && el.hasAttribute("data-testid")) found.push([el, el.getAttribute("data-testid").toUpperCase()]);
      if (convention === "data-spec" && el.hasAttribute("data-spec")) found.push([el, el.getAttribute("data-spec")]);
    });
    Object.keys(hooks.map || {}).forEach(function (id) {
      var selector = hooks.map[id];
      if (root.matches(selector)) found.push([root, id]);
      root.querySelectorAll(selector).forEach(function (el) { found.push([el, id]); });
    });
    found.sort(function (a, b) {
      if (a[0] === b[0]) return 0;
      return a[0].compareDocumentPosition(b[0]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    var els = found.map(function (pair) {
      var el = pair[0];
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      var entry = {
        id: pair[1],
        x: Math.round(r.left - fr.left),
        y: Math.round(r.top - fr.top),
        w: Math.round(r.width),
        h: Math.round(r.height),
        fs: cs.fontSize,
        fw: cs.fontWeight,
        text: textOf(el).replace(/\s+/g, " ").trim(),
      };
      Object.keys(el.dataset).forEach(function (key) {
        if (key !== "testid" && key !== "spec") entry[key] = el.dataset[key];
      });
      return entry;
    });
    function inside(r) {
      return r.right <= fr.right + 0.5 && r.left >= fr.left - 0.5;
    }
    // Any clipping or scrolling ancestor that fits will do: the nearest one may stick out itself (a row in a scroller).
    function clipped(el) {
      for (var p = el.parentElement; p && p !== root; p = p.parentElement) {
        if (getComputedStyle(p).overflowX !== "visible" && inside(p.getBoundingClientRect())) return true;
      }
      return false;
    }
    var overflow = Array.prototype.slice
      .call(root.querySelectorAll("*"))
      .filter(function (el) {
        var r = el.getBoundingClientRect();
        return (r.width || r.height) && !inside(r) && !clipped(el);
      })
      .map(function (el) {
        return el.getAttribute("data-testid") || el.getAttribute("data-spec") || (typeof el.className === "string" && el.className) || el.tagName;
      })
      .slice(0, 10);
    var locked = [document.documentElement, document.body].some(function (el) {
      var y = getComputedStyle(el).overflowY;
      return y === "hidden" || y === "clip";
    });
    return {
      frame: hooks.frame || root.getAttribute("data-frame") || "",
      width: Math.round(fr.width),
      height: locked ? window.innerHeight : Math.ceil(fr.height),
      scrollW: root.scrollWidth,
      clientW: root.clientWidth,
      overflow: overflow,
      els: els,
    };
  }
  globalThis.dumpInventory = dumpInventory;
  return dumpInventory;
})();
