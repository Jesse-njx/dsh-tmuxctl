window.__ModuleLoader__.load({
	id: "@dsh-tmuxctl/bundle",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
	"use strict";
	var __defProp = Object.defineProperty;
	var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
	var __getOwnPropNames = Object.getOwnPropertyNames;
	var __hasOwnProp = Object.prototype.hasOwnProperty;
	var __export = (target, all) => {
	  for (var name in all)
	    __defProp(target, name, { get: all[name], enumerable: true });
	};
	var __copyProps = (to, from, except, desc) => {
	  if (from && typeof from === "object" || typeof from === "function") {
	    for (let key of __getOwnPropNames(from))
	      if (!__hasOwnProp.call(to, key) && key !== except)
	        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
	  }
	  return to;
	};
	var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
	
	// client/index.ts
	var index_exports = {};
	__export(index_exports, {
	  TmuxCaptureNodeView: () => TmuxCaptureNodeView,
	  apply: () => apply,
	  inject: () => inject,
	  tmuxCaptureDefinition: () => tmuxCaptureDefinition
	});
	module.exports = __toCommonJS(index_exports);
	
	// client/definition.ts
	function locationOf(context) {
	  return context.start?.location ?? context.matches[0]?.location ?? { kind: "unresolved" };
	}
	function viewData(state) {
	  return {
	    paneId: state.paneId,
	    target: state.target,
	    lineCount: state.lineCount,
	    truncated: state.truncated,
	    preview: state.preview,
	    fullText: state.fullText
	  };
	}
	var tmuxCaptureDefinition = {
	  kind: "tmux-capture",
	  target: "chat",
	  match: (event) => {
	    if (event.type === "tmux/capture") {
	      return { id: String(event.seq), role: "start" };
	    }
	    return null;
	  },
	  start: (_context, match) => {
	    if (match.event.type !== "tmux/capture") {
	      throw new Error("tmux-capture requires a tmux/capture event");
	    }
	    return { ...match.event.data };
	  },
	  update: (context) => context.state,
	  buildViewNode: (context) => {
	    if (context.state === void 0) return null;
	    return {
	      key: context.key,
	      kind: "tmux-capture",
	      id: context.id,
	      target: "chat",
	      anchorSeq: context.start?.event.seq ?? context.matches[0]?.event.seq ?? 0,
	      location: locationOf(context),
	      visibility: "visible",
	      data: viewData(context.state)
	    };
	  }
	};
	
	// client/node-view.ts
	var import_react = require("react");
	var styles = {
	  row: {
	    display: "flex",
	    flexDirection: "column",
	    gap: "6px",
	    padding: "10px 12px",
	    margin: "4px 0",
	    borderRadius: "8px",
	    background: "rgba(127, 148, 183, 0.08)",
	    border: "1px solid rgba(127, 148, 183, 0.22)",
	    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
	    fontSize: "12px",
	    lineHeight: "1.45"
	  },
	  header: {
	    display: "flex",
	    alignItems: "center",
	    gap: "10px",
	    cursor: "pointer",
	    userSelect: "none",
	    color: "#9FB0CC",
	    fontWeight: 600
	  },
	  caret: {
	    display: "inline-block",
	    width: "12px",
	    color: "#59C9FF"
	  },
	  meta: {
	    color: "#6E82A3",
	    fontWeight: 400
	  },
	  badge: {
	    padding: "1px 6px",
	    borderRadius: "4px",
	    fontSize: "10px",
	    fontWeight: 700,
	    letterSpacing: "0.04em",
	    textTransform: "uppercase",
	    background: "rgba(255, 180, 92, 0.16)",
	    color: "#FFB45C"
	  },
	  pre: {
	    margin: 0,
	    whiteSpace: "pre-wrap",
	    wordBreak: "break-word",
	    color: "#D7E3F5",
	    maxHeight: "340px",
	    overflowY: "auto"
	  },
	  truncated: {
	    color: "#FFB45C"
	  }
	};
	function TmuxCaptureNodeView({ node }) {
	  const data = node.data;
	  const [expanded, setExpanded] = (0, import_react.useState)(false);
	  const lines = expanded ? data.fullText : data.preview;
	  return (0, import_react.createElement)(
	    "div",
	    { style: styles.row },
	    (0, import_react.createElement)(
	      "button",
	      {
	        type: "button",
	        style: styles.header,
	        onClick: () => setExpanded((value) => !value),
	        "aria-expanded": expanded
	      },
	      (0, import_react.createElement)("span", { style: styles.caret }, expanded ? "\u25BE" : "\u25B8"),
	      (0, import_react.createElement)("span", null, `tmux ${data.paneId}`),
	      (0, import_react.createElement)("span", { style: styles.meta }, `${data.target} \xB7 ${data.lineCount} line${data.lineCount === 1 ? "" : "s"}`),
	      data.truncated ? (0, import_react.createElement)("span", { style: styles.badge }, "truncated") : null,
	      (0, import_react.createElement)("span", { style: styles.meta }, expanded ? "collapse" : "expand")
	    ),
	    (0, import_react.createElement)("pre", { style: styles.pre }, lines)
	  );
	}
	
	// client/index.ts
	var inject = ["conversationEvents", "slots"];
	function apply(ctx) {
	  ctx.conversationEvents.register(tmuxCaptureDefinition);
	  ctx.slots.inject(
	    "conversation.chat.node",
	    () => ctx.slots.register(
	      {
	        name: "conversation.chat.node",
	        key: "tmux-capture"
	      },
	      TmuxCaptureNodeView
	    )
	  );
	}
	
		return module.exports;
	}
});
