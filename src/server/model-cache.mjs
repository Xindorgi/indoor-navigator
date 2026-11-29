// Map хранит ключи в порядке использования: самый старый ключ стоит первым.
export function cachedLoader(load, capacity) {
  if (![1, 2, 3].includes(capacity)) throw new Error('MODEL_CACHE_SIZE должен быть 1, 2 или 3');
  const models = new Map();
  return id => {
    if (models.has(id)) {
      const model = models.get(id);
      models.delete(id);
      models.set(id, model);
      return model;
    }
    const model = load(id);
    if (models.size === capacity) models.delete(models.keys().next().value);
    models.set(id, model);
    return model;
  };
}
