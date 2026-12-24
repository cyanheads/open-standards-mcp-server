/**
 * @fileoverview A page's elements and text as they are reported: character sets, the end tags that authors leave out or put in the wrong place, and markup that nobody would write on purpose. Expected values follow the HTML standard's parsing rules, or `docs/sources/web.md` where the walk differs from them.
 * @module tests/services/sources/shared/html-walk
 */

import { describe, expect, it } from 'vitest';
import {
  decodeHtml,
  generatorOf,
  type HtmlElement,
  walkHtml,
} from '../../../../src/services/sources/shared/html-walk.js';

const char = String.fromCodePoint;
const NBSP = char(0xa0);
const REPLACEMENT = char(0xfffd);

/** What a visitor is told: `<p` and `p>` for an element's two ends, and text between them. Text that comes in pieces is one entry. */
function events(html: string, skipped: readonly string[] = []): string[] {
  const seen: string[] = [];
  let isText = false;
  walkHtml(html, {
    open({ tag }) {
      if (skipped.includes(tag)) return 'skip';
      isText = false;
      seen.push(`<${tag}`);
      return;
    },
    close({ tag }) {
      isText = false;
      seen.push(`${tag}>`);
    },
    text(text) {
      if (isText) seen.push(`${seen.pop()}${text}`);
      else seen.push(text);
      isText = true;
    },
  });
  return seen;
}

/** The same in one line. */
const outline = (html: string, skipped?: readonly string[]) => events(html, skipped).join(' ');

/** Every element of a page, in the order they open. */
function elementsOf(html: string): HtmlElement[] {
  const elements: HtmlElement[] = [];
  walkHtml(html, {
    open(element) {
      elements.push(element);
      return;
    },
    close: () => undefined,
    text: () => undefined,
  });
  return elements;
}

/** Whether `</html>` was read. */
const isEnded = (html: string) =>
  walkHtml(html, { open: () => undefined, close: () => undefined, text: () => undefined });

describe('decodeHtml', () => {
  const latin = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));
  const utf8 = (text: string) => new TextEncoder().encode(text);

  it('believes bytes that are UTF-8, whatever the page or the host says they are', () => {
    const page = '<meta charset="iso-8859-1"><p>Mašek – 10 €</p>';
    expect(decodeHtml(utf8(page), 'text/html; charset=windows-1250')).toBe(page);
  });

  it('takes the character set of the Content-Type before the one the page names', () => {
    // 0xE8 is č in ISO 8859-2 and è in Windows-1252, and no UTF-8.
    const page = latin('<meta charset="windows-1252"><p>\xe8</p>');
    expect(decodeHtml(page, 'text/html; charset=ISO-8859-2')).toContain('<p>č</p>');
    expect(decodeHtml(page, 'text/html')).toContain('<p>è</p>');
    expect(decodeHtml(page)).toContain('<p>è</p>');
  });

  it('finds the character set of an older `meta` tag', () => {
    const page = '<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-2">\xe8';
    expect(decodeHtml(latin(page), 'text/html').at(-1)).toBe('č');
  });

  it('looks for it in the first 1,024 bytes', () => {
    const page = (bytesBefore: number) =>
      latin(`${' '.repeat(bytesBefore)}<meta charset=iso-8859-2>\xe8`);
    // The declaration is 25 bytes long, and its closing bracket isn't needed.
    expect(decodeHtml(page(1000)).at(-1)).toBe('č');
    expect(decodeHtml(page(1024)).at(-1)).toBe('è');
  });

  it('takes a page that names none, or none that exists, for Windows-1252', () => {
    const quoted = latin('\x93RFC\x94 \x96 \x85');
    expect(decodeHtml(quoted)).toBe('“RFC” – …');
    expect(decodeHtml(quoted, 'text/html; charset=x-unheard-of')).toBe('“RFC” – …');
    expect(decodeHtml(quoted, 'text/html; charset=iso-8859-1')).toBe('“RFC” – …');
  });

  it('goes on to the page when the Content-Type names a character set that does not exist', () => {
    const page = latin('<meta charset="iso-8859-2">\xe8');
    expect(decodeHtml(page, 'text/html; charset=x-unheard-of').at(-1)).toBe('č');
  });

  it('keeps the rest of a UTF-8 page that has one broken byte', () => {
    const bytes = Uint8Array.from([...utf8('10 € and '), 0xff, ...utf8(' č')]);
    expect(decodeHtml(bytes, 'text/html; charset=utf-8')).toBe(`10 € and ${REPLACEMENT} č`);
  });
});

describe('an element', () => {
  it('has its names in lower case and the first of two attributes with one name', () => {
    const [element] = elementsOf('<SECTION ID="a" id="b" Class="x" data-N=\'1\' HIDDEN title=t>');
    expect(element?.tag).toBe('section');
    expect([...(element?.attributes ?? [])]).toEqual([
      ['id', 'a'],
      ['class', 'x'],
      ['data-n', '1'],
      ['hidden', ''],
      ['title', 't'],
    ]);
  });

  it('has its attributes decoded once', () => {
    const [element] = elementsOf(
      '<a title="a &amp;lt; b &quot;c&quot; &#x3bc;" href="?a=1&copy=2&amp;lang=en&lang=de">',
    );
    // `&copy=` in an attribute is a parameter and no sign, as in every browser.
    expect([...(element?.attributes.values() ?? [])]).toEqual([
      'a &lt; b "c" μ',
      '?a=1&copy=2&lang=en&lang=de',
    ]);
  });

  it('is found by its id, and an `a` by its name too', () => {
    const elements = elementsOf(
      '<p id=one></p><a name=two></a><a name=no id=three></a><p name=no></p><p id=""></p><a id="" name=four></a>',
    );
    expect(elements.map(({ id }) => id)).toEqual([
      'one',
      'two',
      'three',
      undefined,
      undefined,
      'four',
    ]);
  });

  it('has each class between white space, whole', () => {
    const [element] = elementsOf('<p class="note\n lang-json\twarning">');
    expect(
      ['note', 'lang-json', 'warning', 'lang', 'Note', ''].map((c) => element?.has(c)),
    ).toEqual([true, true, true, false, false, false]);
    expect(elementsOf('<p>')[0]?.has('note')).toBe(false);
  });

  it('knows the elements around it and not itself', () => {
    const em = elementsOf('<div id=a><div id=b><p><em id=c>').at(-1);
    expect(em?.closest(({ tag }) => tag === 'div')?.id).toBe('b');
    expect(em?.closest(({ id }) => id === 'a')?.tag).toBe('div');
    expect(em?.closest(({ tag }) => tag === 'em')).toBeUndefined();
  });
});

describe('text', () => {
  it.each([
    ['a reference is decoded once', '&amp;lt;b&amp;gt; &lt;i&gt;', '&lt;b&gt; <i>'],
    ['a name needs no semicolon where it never did', 'a&nbspb &copy 2026', `a${NBSP}b © 2026`],
    ['a name that is none stays', 'AT&T &unheard; &;', 'AT&T &unheard; &;'],
    ['a name of two characters', '&NotEqualTilde;', `${char(0x2242)}${char(0x338)}`],
    ['numbers', '&#8212;&#x2014;&#X2014;&#8212 x', '——— x'.replace('———', '————')],
    ['a number of a Windows character', '&#147;q&#148; &#128;', '“q” €'],
    ['a number past the last character', '[&#x110000;][&#99999999999;]', '[�][�]'],
    ['half a surrogate pair', '[&#xD83D;][&#xDE00;]', '[�][�]'],
    ['the number zero', '[&#0;]', '[�]'],
    ['a whole character past the first plane', '&#x1F600;', '😀'],
    ['a number without digits', '&#; &#x;', '&#; &#x;'],
    ['a lone opening bracket', 'a < b <= c <3 <', 'a < b <= c <3 <'],
  ])('%s', (_, html, text) => {
    expect(events(`<p>${html}</p>`)).toEqual(['<p', text, 'p>']);
  });

  it('has line feeds for every kind of line end, and no byte order mark', () => {
    expect(events(`${char(0xfeff)}a\r\nb\rc\nd\r\r\ne`)).toEqual(['a\nb\nc\nd\n\ne']);
    expect(elementsOf('<p title="a\r\nb">')[0]?.attributes.get('title')).toBe('a\nb');
  });

  it('is read as it stands where HTML knows no markup', () => {
    expect(events('<title>A <b>&amp; C</title>')).toEqual(['<title', 'A <b>& C', 'title>']);
    expect(events('<textarea><p>&lt;</textarea>')).toEqual(['<textarea', '<p><', 'textarea>']);
    expect(events('<script>if (a<b && "</p>") x("&lt;")</script>c')).toEqual([
      '<script',
      'if (a<b && "</p>") x("&lt;")',
      'script>',
      'c',
    ]);
    expect(events('<style>a>b{}</p></STYLE>c')).toEqual(['<style', 'a>b{}</p>', 'style>', 'c']);
  });
});

describe('markup that nobody would write on purpose', () => {
  it.each([
    ['a comment', 'a<!-- <p> -->b', 'ab'],
    ['a comment with dashes and brackets in it', 'a<!-- > -- > --->b', 'ab'],
    ['a comment that ends as it begins', 'a<!-->b', 'ab'],
    ['a comment that ends one dash later', 'a<!--->b', 'ab'],
    ['a comment that ends with an exclamation mark', 'a<!-- x --!>b', 'ab'],
    ['a comment that never ends', 'a<!-- <p>b', 'a'],
    ['a processing instruction', 'a<?xml version="1.0"?>b', 'ab'],
    ['a second doctype', 'a<!DOCTYPE html>b', 'ab'],
    ['an end tag without a name', 'a</>b', 'ab'],
    ['an end tag that begins with a digit', 'a</3>b', 'ab'],
  ])('%s', (_, html, text) => {
    expect(events(html)).toEqual([text]);
  });

  it('CDATA, which is a comment outside a drawing or a formula', () => {
    expect(events('a<![CDATA[x]]>b')).toEqual(['ab']);
  });

  it.each([
    ['white space in an end tag', '<ul><li >a</li ><li>b</li\n></ul >c'],
    ['attributes in an end tag', '<ul><li>a</li class="x"><li>b</li/></ul>c'],
  ])('%s', (_, html) => {
    expect(outline(html)).toBe('<ul <li a li> <li b li> ul> c');
  });

  it('a tag inside the name of a tag', () => {
    // The name is all of `em<b`, and `</em<b>` ends it.
    expect(outline('<p>a<em<b>c</em<b>d</p>')).toBe('<p a <em<b c em<b> d p>');
  });

  it.each([
    ['in its name', 'a<p>b<di'],
    ['in an attribute', 'a<p>b<div class="x'],
    ['before its bracket', 'a<p>b<div '],
  ])('a tag that the page ends %s', (_, html) => {
    expect(outline(html)).toBe('a <p b p>');
  });
});

describe('tags', () => {
  it('of elements that hold nothing close at once', () => {
    expect(outline('a<br>b<br/>c<IMG src=x>d<hr>e<wbr>f')).toBe(
      'a <br br> b <br br> c <img img> d <hr hr> e <wbr wbr> f',
    );
    expect(outline('a</br>b</hr>c')).toBe('a <br br> bc');
  });

  it('with a slash at the end are opening tags, but in a drawing or a formula', () => {
    expect(outline('<a/>b</a><div/>c</div>')).toBe('<a b a> <div c div>');
    expect(outline('<table><tr><td/>x</table>')).toBe('<table <tr <td x td> tr> table>');
    expect(outline('<svg><path/>x<g><circle/></g></svg><p/>y')).toBe(
      '<svg <path path> x <g <circle circle> g> svg> <p y p>',
    );
    expect(outline('<math><mi/>x</math>')).toBe('<math <mi mi> x math>');
  });

  it('of the page itself end nothing, since text can follow them', () => {
    expect(outline('<html><body><p>a</body></html>b')).toBe('<html <body <p ab p> body> html>');
  });

  it('that were left open are closed at the end, innermost first', () => {
    expect(outline('<div><ul><li><em>a')).toBe('<div <ul <li <em a em> li> ul> div>');
  });
});

describe('end tags that authors leave out', () => {
  it.each([
    ['an item', '<ul><li>a<li>b</ul>', '<ul <li a li> <li b li> ul>'],
    [
      'an item with a list in it',
      '<ul><li>a<ul><li>b<li>c</ul><li>d</ul>',
      '<ul <li a <ul <li b li> <li c li> ul> li> <li d li> ul>',
    ],
    [
      'an item with a box in it',
      '<ol><li><div>a<li>b</ol>',
      '<ol <li <div a div> li> <li b li> ol>',
    ],
    [
      'a term and its description',
      '<dl><dt>a<dt>b<dd>c<dd>d<dt>e</dl>',
      '<dl <dt a dt> <dt b dt> <dd c dd> <dd d dd> <dt e dt> dl>',
    ],
    [
      'a description with a list in it',
      '<dl><dt>a<dd>b<dl><dt>c<dd>d</dl><dt>e</dl>',
      '<dl <dt a dt> <dd b <dl <dt c dt> <dd d dd> dl> dd> <dt e dt> dl>',
    ],
    [
      'cells and rows',
      '<table><tr><th>a<td>b<tr><td>c</table>',
      '<table <tr <th a th> <td b td> tr> <tr <td c td> tr> table>',
    ],
    [
      'groups of rows',
      '<table><caption>t<thead><tr><th>a<tbody><tr><td>b<tfoot><tr><td>c</table>',
      '<table <caption t caption> <thead <tr <th a th> tr> thead> <tbody <tr <td b td> tr> tbody> <tfoot <tr <td c td> tr> tfoot> table>',
    ],
    [
      'a cell with a table in it',
      '<table><tr><td>a<table><tr><td>b<td>c</table>d<td>e</table>',
      '<table <tr <td a <table <tr <td b td> <td c td> tr> table> d td> <td e td> tr> table>',
    ],
    [
      'a cell with a list in it',
      '<table><tr><td><ul><li>a<li>b<td>c</table>',
      '<table <tr <td <ul <li a li> <li b li> ul> td> <td c td> tr> table>',
    ],
    ['a paragraph', '<p>a<p>b<div>c</div>', '<p a p> <p b p> <div c div>'],
    ['a paragraph with a part marked', '<p>a<em>b<p>c', '<p a <em b em> p> <p c p>'],
    ['a paragraph before a heading', '<p>a<h2>b</h2>', '<p a p> <h2 b h2>'],
    ['a paragraph before a line', '<p>a<hr>b', '<p a p> <hr hr> b'],
    ['a paragraph before a list', '<p>a<ul><li>b</ul>', '<p a p> <ul <li b li> ul>'],
    [
      'the head',
      '<head><title>t</title><meta name=x><p>a',
      '<head <title t title> <meta meta> head> <p a p>',
    ],
    ['the head before the body', '<head><link><body>a', '<head <link link> head> <body a body>'],
    ['a link', '<a>b<a>c</a>d', '<a b a> <a c a> d'],
    ['a heading before the next', '<h2>a<h3>b</h3>', '<h2 a h2> <h3 b h3>'],
  ])('%s', (_, html, expected) => {
    expect(outline(html)).toBe(expected);
  });

  it.each([
    // Each of these would go wrong if the search for the open element went on past the one that stops it.
    ['an item in a new list', '<ul><li>a<ol><li>b', '<ul <li a <ol <li b li> ol> li> ul>'],
    [
      'an item in a cell',
      '<ul><li><table><tr><td><li>a</table>',
      '<ul <li <table <tr <td <li a li> td> tr> table> li> ul>',
    ],
    [
      'a term in a cell',
      '<dl><dd><table><tr><td><dt>a</table>',
      '<dl <dd <table <tr <td <dt a dt> td> tr> table> dd> dl>',
    ],
    ['a paragraph in an item', '<p>a<button><p>b</button>', '<p a <button <p b p> button> p>'],
    [
      'a part of the text, before which a paragraph goes on',
      '<p>a<span>b</span>',
      '<p a <span b span> p>',
    ],
    ['a link in a box', '<a>b<div><a>c</a>', '<a b <div <a c a> div> a>'],
  ])('and %s closes nothing further out', (_, html, expected) => {
    expect(outline(html)).toBe(expected);
  });
});

describe('end tags in the wrong place', () => {
  it.each([
    ['of an element that is not open', '<p>a</em></section></table>b</p>', '<p ab p>'],
    ['of one that has ended', '<em>a</em></em>b', '<em a em> b'],
    ['of a box around open parts of the text', '<div><em>a</div>b', '<div <em a em> div> b'],
    ['of a part of the text around a box', '<em>a<div>b</em>c</div>d', '<em a <div bc div> d em>'],
    [
      'of an item outside its list',
      '<ul><li>a<ul>b</li>c</ul>d</ul>',
      '<ul <li a <ul bc ul> d li> ul>',
    ],
    [
      'of a description outside its list',
      '<dl><dd>a<ul>b</dd>c</ul>d</dl>',
      '<dl <dd a <ul bc ul> d dd> dl>',
    ],
    [
      'of a paragraph outside a table',
      '<p>a<span><table><tr><td>b</p>c</table>',
      '<p a <span span> p> <table <tr <td bc td> tr> table>',
    ],
    [
      'of a box outside a cell',
      '<div><table><tr><td>a</div>b<td>c</table>d',
      '<div <table <tr <td ab td> <td c td> tr> table> d div>',
    ],
    [
      'of a row outside the inner table',
      '<table><tr><td><table>a</tr>b</table>c',
      '<table <tr <td <table ab table> c td> tr> table>',
    ],
    [
      'of a table inside a cell with open boxes',
      '<table><tr><td><div><ul><li>a</table>b',
      '<table <tr <td <div <ul <li a li> ul> div> td> tr> table> b',
    ],
    ['of another heading', '<h2>a</h3>b', '<h2 a h2> b'],
    [
      'of an element the page defines, around boxes',
      '<emu-clause><div>a</emu-clause>b',
      '<emu-clause <div a div> emu-clause> b',
    ],
  ])('%s', (_, html, expected) => {
    expect(outline(html)).toBe(expected);
  });
});

describe('drawings and formulas', () => {
  it('hold CDATA, which is text there', () => {
    expect(events('<svg><text><![CDATA[a > b & <c>]]></text></svg>')).toEqual([
      '<svg',
      '<text',
      'a > b & <c>',
      'text>',
      'svg>',
    ]);
  });

  it('end where the page goes on when their end tag is missing', () => {
    expect(outline('<svg><g>a<p>b</p>')).toBe('<svg <g a g> svg> <p b p>');
    expect(outline('<p><math><mrow>a<div>b</div>')).toBe(
      '<p <math <mrow a mrow> math> p> <div b div>',
    );
  });

  it('can hold a piece of the page, which does not end them', () => {
    expect(outline('<svg><foreignObject><p>a</p></foreignObject><path/></svg>b')).toBe(
      '<svg <foreignobject <p a p> foreignobject> <path path> svg> b',
    );
    expect(outline('<svg><desc><p>a</p></desc></svg>')).toBe('<svg <desc <p a p> desc> svg>');
  });
});

describe('an element that is skipped', () => {
  it('leaves nothing of what it holds', () => {
    expect(outline('a<svg>b<g><path/>c</g></svg>d', ['svg'])).toBe('ad');
    expect(outline('a<div>b<br><p>c<div>d</div>e</div>f', ['div'])).toBe('af');
  });

  it('can be a drawing that was left open, which ends where the page goes on', () => {
    expect(outline('a<svg>b<g>c<br><p>d</p></g></svg>e', ['svg'])).toBe('a <br br> <p d p> e');
  });

  it('ends with the element around it', () => {
    expect(outline('<ul><li><nav>a<li>b</ul>c', ['nav'])).toBe('<ul <li li> <li b li> ul> c');
  });

  it('can be one that holds nothing', () => {
    expect(outline('a<br>b<img>c', ['br'])).toBe('ab <img img> c');
  });
});

describe('elements nested deeper than 256', () => {
  const nested = (depth: number, inner: string) =>
    `${'<div>'.repeat(depth)}${inner}${'</div>'.repeat(depth)}`;

  it('are not reported, and their text is', () => {
    const [last, first] = [events(nested(255, '<em>a</em>')), events(nested(256, '<em>a</em>'))];
    expect(last.slice(254, 259)).toEqual(['<div', '<em', 'a', 'em>', 'div>']);
    expect(first.slice(254, 259)).toEqual(['<div', '<div', 'a', 'div>', 'div>']);
  });

  it('end nothing but themselves', () => {
    // Four of the 260 have no place, and the first four end tags are theirs.
    const seen = events(`${'<div>'.repeat(260)}a${'</div>'.repeat(4)}b</div>c`);
    expect(seen.slice(255, 260)).toEqual(['<div', 'ab', 'div>', 'c', 'div>']);
    expect(events(`${'<div>'.repeat(256)}<em>a</em></em>b`).slice(256, 258)).toEqual([
      'ab',
      'div>',
    ]);
  });

  it('are forgotten when the element around them ends', () => {
    // The two `em` that had no place are gone with the list, so the last end tag is that of the `em` outside.
    const html = `<em>${'<ul>'.repeat(255)}<em><em>a</ul>${'</ul>'.repeat(254)}b</em>c`;
    expect(events(html).slice(-3)).toEqual(['b', 'em>', 'c']);
  });

  it('can be 5,000', () => {
    const seen = events(nested(5000, 'a'));
    expect(seen).toHaveLength(256 + 1 + 256);
    expect(seen[256]).toBe('a');
  });
});

describe('the end of the page', () => {
  it.each([
    ['<html><p>a</html>', true],
    ['<p>a</HTML >\n', true],
    ['<html><p>a</html><!-- x -->', true],
    ['<html><p>a', false],
    ['<html><p>a</html', false],
    ['<html><p>a<!-- </html>', false],
    ['<html><script>"</html>"', false],
    ['', false],
  ])('%s: %s', (html, expected) => {
    expect(isEnded(html)).toBe(expected);
  });
});

describe('generatorOf', () => {
  it.each([
    ['<head><meta name="generator" content="xml2rfc 3.12.10"></head>', 'xml2rfc 3.12.10'],
    ['<META content=" ReSpec 35.4.1 " NAME=Generator>', 'ReSpec 35.4.1'],
    ['<meta name=generator content=""><meta name=generator content="Bikeshed">', 'Bikeshed'],
    ['<meta name=generator content="A"><meta name=generator content="B">', 'A'],
    ['<meta name="author" content="xml2rfc 3.12.10">', undefined],
    ['<head></head><body><meta name=generator content="late">', undefined],
    ['<head><title>x</title><BODY><meta name=generator content="late">', undefined],
    ['<!-- <meta name=generator content="hidden"> --><meta name=generator content="B">', 'B'],
  ])('%s: %s', (html, expected) => {
    expect(generatorOf(html)).toBe(expected);
  });
});
