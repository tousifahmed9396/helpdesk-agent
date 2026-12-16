def chunk_words(text: str, size: int, overlap: int) -> list[str]:
    if size <= 0:
        raise ValueError('size must be positive')
    if overlap < 0 or overlap >= size:
        raise ValueError('overlap must be >= 0 and < size')
    words = text.split()
    if not words:
        return []
    step = size - overlap
    return [
        ' '.join(words[i : i + size])
        for i in range(0, max(len(words) - overlap, 1), step)
    ]
