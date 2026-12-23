// Our own 404 page: the built-in one uses inline styles, which the security policy blocks.
export default function NotFound() {
  return <div className="shell"><div className="panel"><p className="prompt">404</p><a href="/">Awaaz Business</a></div></div>;
}
