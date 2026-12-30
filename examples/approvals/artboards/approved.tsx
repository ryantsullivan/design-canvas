import { Badge, Heading, Stack, Text } from '@kit';
import { motion, MotionConfig } from 'motion/react';

const comes = (delay: number) => ({
  initial: { opacity: 0, y: 24 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.6, delay },
});

export default function Approved() {
  return (
    <MotionConfig reducedMotion="user">
      <Stack gap={6} padding={8} align="center" justify="center" style={{ height: '100%' }}>
        <motion.div {...comes(0.2)}>
          <Badge tone="success">Approved</Badge>
        </motion.div>
        <motion.div {...comes(0.6)}>
          <Heading level={1}>Sam starts with a laptop</Heading>
        </motion.div>
        <motion.div {...comes(1)}>
          <Text>One request, one answer, the same morning.</Text>
        </motion.div>
      </Stack>
    </MotionConfig>
  );
}
