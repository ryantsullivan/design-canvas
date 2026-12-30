//! What stands in for modules that only work with a framework around them: a link is a link, and a
//! picture is a picture.

use std::path::{Path, PathBuf};

const FOLDER: &str = "/design-canvas-stand-in";

const NAVIGATION: &str = r"
const none = () => {};
const router = { push: none, replace: none, back: none, forward: none, refresh: none, prefetch: async () => {}, pathname: '/', asPath: '/', route: '/', query: {}, isReady: true, events: { on: none, off: none, emit: none } };
export const useRouter = () => router;
export const usePathname = () => '/';
// The same each time, as the real ones are until the address changes.
const [search, params, segments] = [new URLSearchParams(), {}, []];
export const useSearchParams = () => search;
export const useParams = () => params;
export const useSelectedLayoutSegment = () => null;
export const useSelectedLayoutSegments = () => segments;
export const redirect = none;
export const notFound = none;
export const withRouter = (Shown) => (props) => <Shown {...props} router={router} />;
export default router;
";

const ALL: [(&str, &str); 10] = [
    (
        // What packages were built with for development.
        "react/jsx-dev-runtime",
        r"import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
export { Fragment };
export const jsxDEV = (type, props, key, several) => (several ? jsxs : jsx)(type, props, key);",
    ),
    (
        "next/link",
        r"export default function Link({ href, as, replace, scroll, shallow, passHref, prefetch, locale, legacyBehavior, onNavigate, ...rest }) {
  return <a href={typeof href === 'string' ? href : (href?.pathname ?? '#')} {...rest} />;
}",
    ),
    (
        "next/image",
        r"export default function Image({ src, fill, priority, quality, placeholder, blurDataURL, loader, unoptimized, preload, style, width, height, ...rest }) {
  const file = src?.default ?? src;
  const from = typeof file === 'string' ? file : file?.src;
  const size = fill ? {} : { width: width ?? file?.width, height: height ?? file?.height };
  const all = fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...style } : style;
  return <img src={from} style={all} {...size} {...rest} />;
}",
    ),
    (
        "next/dynamic",
        r"import { Suspense, lazy } from 'react';
export default function dynamic(from, given) {
  const { loader = from, loading: Loading } = { ...(typeof from === 'object' ? from : {}), ...given };
  const Shown = lazy(async () => {
    const all = await (typeof loader === 'function' ? loader() : loader);
    return { default: all?.default ?? all };
  });
  return (props) => <Suspense fallback={Loading ? <Loading /> : null}><Shown {...props} /></Suspense>;
}",
    ),
    ("next/navigation", NAVIGATION),
    ("next/router", NAVIGATION),
    (
        "next/font/google",
        "module.exports = new Proxy({}, { get: (_, name) => name === '__esModule' ? false : () => ({ className: '', variable: '', style: {} }) });",
    ),
    ("next/font/local", "export default () => ({ className: '', variable: '', style: {} });"),
    ("server-only", ""),
    ("client-only", ""),
];

/// The file that stands in for a module, if one does. It is not on the disk.
pub fn path(name: &str) -> Option<PathBuf> {
    let at = ALL.iter().position(|(n, _)| *n == name)?;
    Some(Path::new(FOLDER).join(at.to_string()))
}

pub fn code(file: &Path) -> Option<&'static str> {
    let at: usize = file.strip_prefix(FOLDER).ok()?.to_str()?.parse().ok()?;
    ALL.get(at).map(|(_, code)| *code)
}
