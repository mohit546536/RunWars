import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

interface AiMarkdownTextProps {
  content: string;
}

/**
 * Renders inline **bold**, *italic*, and `code` tokens safely using native Text nodes.
 */
function renderInlineTokens(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIndex = 0;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }

    const token = match[0];
    const tokenKey = `${keyPrefix}-${tokenIndex}`;
    tokenIndex += 1;

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <Text key={tokenKey} style={styles.bold}>
          {token.slice(2, -2)}
        </Text>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <Text key={tokenKey} style={styles.inlineCode}>
          {token.slice(1, -1)}
        </Text>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <Text key={tokenKey} style={styles.italic}>
          {token.slice(1, -1)}
        </Text>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

/**
 * Lightweight, safe React Native Markdown renderer for AI Coach replies.
 * Avoids WebView/HTML dependencies and supports headings, bullet/numbered lists, bold, italic, and code.
 */
export const AiMarkdownText: React.FC<AiMarkdownTextProps> = ({ content }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (blocks.length > 0) {
        blocks.push(<View key={`sp-${i}`} style={styles.spacer} />);
      }
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(
        <Text
          key={`h-${i}`}
          style={[
            styles.heading,
            level === 1 && styles.h1,
            level === 2 && styles.h2,
            level >= 3 && styles.h3,
          ]}
        >
          {renderInlineTokens(headingMatch[2], `ht-${i}`)}
        </Text>
      );
      continue;
    }

    // Bullet list (- or *)
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      blocks.push(
        <View key={`bl-${i}`} style={styles.listRow}>
          <Text style={styles.bullet}>•</Text>
          <Text style={styles.listText}>
            {renderInlineTokens(bulletMatch[1], `bt-${i}`)}
          </Text>
        </View>
      );
      continue;
    }

    // Numbered list (1. ...)
    const numberMatch = /^(\d+)[.)]\s+(.+)$/.exec(trimmed);
    if (numberMatch) {
      blocks.push(
        <View key={`nl-${i}`} style={styles.listRow}>
          <Text style={styles.numberLabel}>{numberMatch[1]}.</Text>
          <Text style={styles.listText}>
            {renderInlineTokens(numberMatch[2], `nt-${i}`)}
          </Text>
        </View>
      );
      continue;
    }

    // Regular paragraph line
    blocks.push(
      <Text key={`p-${i}`} style={styles.paragraph}>
        {renderInlineTokens(trimmed, `pt-${i}`)}
      </Text>
    );
  }

  return <View style={styles.container}>{blocks}</View>;
};

const styles = StyleSheet.create({
  container: {
    gap: 3,
  },
  spacer: {
    height: 6,
  },
  paragraph: {
    fontSize: 14.5,
    lineHeight: 21,
    color: '#E7EEEF',
  },
  heading: {
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 4,
    marginBottom: 2,
  },
  h1: {
    fontSize: 16.5,
    lineHeight: 22,
  },
  h2: {
    fontSize: 15.5,
    lineHeight: 21,
  },
  h3: {
    fontSize: 14.5,
    lineHeight: 20,
    color: '#5FF218',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: 2,
  },
  bullet: {
    width: 14,
    fontSize: 15,
    lineHeight: 21,
    color: '#5FF218',
    fontWeight: '700',
  },
  numberLabel: {
    width: 20,
    fontSize: 14,
    lineHeight: 21,
    color: '#5FF218',
    fontWeight: '700',
  },
  listText: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 21,
    color: '#E7EEEF',
  },
  bold: {
    fontWeight: '700',
    color: '#FFFFFF',
  },
  italic: {
    fontStyle: 'italic',
    color: '#CBD5D9',
  },
  inlineCode: {
    fontFamily: 'monospace',
    fontSize: 13,
    backgroundColor: '#1B2527',
    color: '#7CFF24',
  },
});
