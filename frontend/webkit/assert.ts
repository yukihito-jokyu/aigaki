export default {
  equal(got: unknown, want: unknown, message = "") {
    if (!Object.is(got, want)) throw new Error(`${message}\n得た値: ${got}\n正しい値: ${want}`);
  },
};
