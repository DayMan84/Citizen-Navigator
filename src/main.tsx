// The location title has its own small window, which must not load the whole map.
if (location.hash.startsWith('#title=')) void import('./title')
else void import('./start')
