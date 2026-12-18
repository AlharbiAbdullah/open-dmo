import DOMPurify from "dompurify";
import { marked } from "marked";
import { useMemo } from "react";

/** Sanitized markdown rendering for completed assistant messages and documents. */
export function Markdown({ text }: { text: string }) {
	const html = useMemo(() => {
		const raw = marked.parse(text, { async: false });
		// Air-gap hardening: no element that auto-fetches a URL may survive
		// sanitization (a remote <img> would leak a request off-box), inline
		// style can smuggle url(...) fetches, and links may only be local or
		// mailto — `/` must not match protocol-relative `//host`.
		return DOMPurify.sanitize(typeof raw === "string" ? raw : "", {
			FORBID_TAGS: ["img", "picture", "source", "video", "audio", "iframe", "svg", "math", "object", "embed"],
			FORBID_ATTR: ["src", "srcset", "ping", "style"],
			ALLOWED_URI_REGEXP: /^(?:#|\/(?![/\\])|\.\/|mailto:)/i,
		});
	}, [text]);
	// biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via DOMPurify above
	return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
