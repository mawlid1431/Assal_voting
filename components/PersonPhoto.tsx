import { useState } from 'react';

interface PersonPhotoProps {
    name: string;
    src: string | null | undefined;
    className?: string;
    initialsClassName?: string;
}

function initialsOf(name: string) {
    return name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0]?.toUpperCase() ?? '')
        .join('');
}

export function PersonPhoto({ name, src, className = '', initialsClassName = 'text-3xl' }: PersonPhotoProps) {
    const [failedSrc, setFailedSrc] = useState<string | null>(null);

    if (!src || failedSrc === src) {
        return (
            <div
                role="img"
                aria-label={name}
                className={`flex items-center justify-center bg-gradient-to-br from-green-600 to-red-600 text-white font-bold select-none ${className}`}
            >
                <span className={initialsClassName}>{initialsOf(name)}</span>
            </div>
        );
    }

    return (
        <img
            src={src}
            alt={name}
            onError={() => setFailedSrc(src)}
            className={`object-cover ${className}`}
        />
    );
}
