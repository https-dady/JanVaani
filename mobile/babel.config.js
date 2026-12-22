function transformImportMeta({ types: t }) {
  return {
    visitor: {
      MetaProperty(path) {
        if (path.node.meta.name === 'import' && path.node.property.name === 'meta') {
          path.replaceWith(
            t.objectExpression([
              t.objectProperty(
                t.identifier('url'),
                t.conditionalExpression(
                  t.binaryExpression(
                    '!==',
                    t.unaryExpression('typeof', t.identifier('window')),
                    t.stringLiteral('undefined')
                  ),
                  t.memberExpression(
                    t.memberExpression(t.identifier('window'), t.identifier('location')),
                    t.identifier('href')
                  ),
                  t.stringLiteral('')
                )
              )
            ])
          );
        }
      }
    }
  };
}

module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      transformImportMeta,
      '@babel/plugin-transform-class-static-block',
      'react-native-reanimated/plugin'
    ]
  };
};
