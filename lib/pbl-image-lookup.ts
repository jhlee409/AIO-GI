const extensions = ['.jpg', '.jpeg', '.png', '.bmp', '.gif', '.webp'];

export async function findPblImage<T>(name: string, lookup: (candidate: string) => Promise<T | undefined>) {
    const lowerName = name.toLowerCase();
    const hasExtension = extensions.some(extension => lowerName.endsWith(extension));
    if (hasExtension) {
        const exact = await lookup(name);
        if (exact !== undefined) return exact;
    }

    const jpg = await lookup(name + extensions[0]);
    if (jpg !== undefined) return jpg;

    const alternatives = await Promise.all(extensions.slice(1).map(extension => lookup(name + extension)));
    return alternatives.find(candidate => candidate !== undefined) ?? (hasExtension ? undefined : await lookup(name));
}
