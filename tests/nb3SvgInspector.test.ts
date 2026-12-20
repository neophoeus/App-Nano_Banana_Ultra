/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';
import {
    MAX_SVG_PAYLOAD_BYTES,
    applySvgInspectorEdits,
    decodeSvgDataUrl,
    encodeSvgToDataUrl,
    inspectSvgDataUrl,
    sanitizeSvgDataUrl,
} from '../utils/nb3SvgInspector';

describe('nb3SvgInspector', () => {
    it('strips unsafe tags, event handlers, javascript: hrefs, and external url() styles', () => {
        const dirtySvg = [
            '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" onload="alert(1)">',
            '  <script>alert("xss")</script>',
            '  <foreignObject width="100" height="100"><div>bad</div></foreignObject>',
            '  <iframe src="https://evil.example"></iframe>',
            '  <g id="hero" fill="#112233" onclick="steal()">',
            '    <a href="javascript:alert(1)"><rect width="50" height="50" style="fill: url(https://evil.example/a.png); stroke: #ff0000" /></a>',
            '    <image xlink:href="https://evil.example/tracker.png" width="10" height="10" />',
            '  </g>',
            '  <text x="10" y="30" fill="#00FF00" font-size="20">Hello</text>',
            '</svg>',
        ].join('\n');

        const dataUrl = encodeSvgToDataUrl(dirtySvg);
        const sanitized = sanitizeSvgDataUrl(dataUrl);
        expect(sanitized).not.toBeNull();

        const decoded = decodeSvgDataUrl(sanitized!)!;
        expect(decoded).not.toMatch(/<script/i);
        expect(decoded).not.toMatch(/<foreignobject/i);
        expect(decoded).not.toMatch(/<iframe/i);
        expect(decoded).not.toMatch(/\bonload=/i);
        expect(decoded).not.toMatch(/\bonclick=/i);
        expect(decoded).not.toMatch(/javascript:/i);
        expect(decoded).not.toMatch(/https:\/\/evil\.example/i);
        expect(decoded).toContain('Hello');
        expect(decoded).toContain('#ff0000');
    });

    it('inspects and edits <text> and <g> nodes with UTF-8 CJK round-trip', () => {
        const svg = [
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">',
            '  <g id="card-bg" fill="#224466"><rect width="320" height="180" /></g>',
            '  <text x="20" y="60" fill="#111111" font-family="Inter" font-size="24">Initial Title</text>',
            '</svg>',
        ].join('');

        const initialDataUrl = encodeSvgToDataUrl(svg);
        const inspected = inspectSvgDataUrl(initialDataUrl);
        expect(inspected).not.toBeNull();
        expect(inspected!.width).toBe(320);
        expect(inspected!.height).toBe(180);
        expect(inspected!.textNodes).toEqual([
            {
                index: 0,
                text: 'Initial Title',
                fill: '#111111',
                fontFamily: 'Inter',
                fontSize: 24,
            },
        ]);
        expect(inspected!.groupNodes).toEqual([
            {
                index: 0,
                label: 'card-bg',
                fill: '#224466',
            },
        ]);

        const editedUrl = applySvgInspectorEdits(initialDataUrl, {
            textEdits: [
                {
                    index: 0,
                    text: '你好世界 🍌',
                    fill: 'f0a',
                    fontFamily: 'Playfair Display',
                    fontSize: 999, // clamps to 512
                },
            ],
            groupEdits: [{ index: 0, fill: '#00aaff' }],
        });
        expect(editedUrl).not.toBeNull();

        const reInspected = inspectSvgDataUrl(editedUrl!);
        expect(reInspected!.textNodes[0]).toEqual({
            index: 0,
            text: '你好世界 🍌',
            fill: '#FF00AA',
            fontFamily: 'Playfair Display',
            fontSize: 512,
        });
        expect(reInspected!.groupNodes[0].fill).toBe('#00AAFF');
    });

    it('falls back to top-level styled vector shapes when no <g> exists', () => {
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect id="box" width="80" height="80" fill="#123456" /></svg>';
        const inspected = inspectSvgDataUrl(encodeSvgToDataUrl(svg));
        expect(inspected!.groupNodes).toEqual([{ index: 0, label: 'box', fill: '#123456' }]);
    });

    it('returns null for malformed XML and oversized payloads', () => {
        expect(inspectSvgDataUrl(encodeSvgToDataUrl('<svg><unclosed>'))).toBeNull();
        expect(inspectSvgDataUrl('data:image/png;base64,AAAA')).toBeNull();

        const hugePayload = `<svg xmlns="http://www.w3.org/2000/svg"><text>${'a'.repeat(MAX_SVG_PAYLOAD_BYTES + 16)}</text></svg>`;
        expect(inspectSvgDataUrl(hugePayload)).toBeNull();
    });

    it('blocks style/@import, SMIL animate/set, custom-prefix x:href, data:image/svg+xml, DOCTYPE, and clamps oversized dimensions', () => {
        const doctypeSvg = '<!DOCTYPE svg [<!ENTITY xxe "bad">]><svg xmlns="http://www.w3.org/2000/svg"><text>&xxe;</text></svg>';
        expect(inspectSvgDataUrl(encodeSvgToDataUrl(doctypeSvg))).toBeNull();

        const bypassSvg = [
            '<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink" width="100000" height="100000">',
            '  <style>@import "https://evil.test/x.css";</style>',
            '  <animate attributeName="href" to="javascript:alert(1)" />',
            '  <set attributeName="xlink:href" to="javascript:alert(1)" />',
            '  <a x:href="javascript:alert(1)"><rect width="10" height="10" style="fill: url(/*c*/https://evil.test/a.png)" /></a>',
            '  <image href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" width="10" height="10" />',
            '  <text x="5" y="15">Safe</text>',
            '</svg>',
        ].join('\n');

        const inspected = inspectSvgDataUrl(encodeSvgToDataUrl(bypassSvg));
        expect(inspected).not.toBeNull();
        expect(inspected!.width).toBeLessThanOrEqual(4096);
        expect(inspected!.height).toBeLessThanOrEqual(4096);
        expect(inspected!.sanitizedSvg).not.toMatch(/<style/i);
        expect(inspected!.sanitizedSvg).not.toMatch(/<animate/i);
        expect(inspected!.sanitizedSvg).not.toMatch(/<set\b/i);
        expect(inspected!.sanitizedSvg).not.toMatch(/javascript:/i);
        expect(inspected!.sanitizedSvg).not.toMatch(/evil\.test/i);
        expect(inspected!.sanitizedSvg).not.toMatch(/data:image\/svg\+xml/i);
        expect(inspected!.sanitizedSvg).toContain('Safe');
    });
});
