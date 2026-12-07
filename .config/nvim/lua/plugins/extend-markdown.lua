return {
  { "iamcco/markdown-preview.nvim", enabled = false },
  {
    "mfussenegger/nvim-lint",
    optional = true,
    -- Drop MD013 (line-length) from markdownlint-cli2 results everywhere.
    opts = function()
      local linter = require("lint").linters["markdownlint-cli2"]
      local parse = linter.parser
      linter.parser = function(...)
        return vim.tbl_filter(function(d)
          return not d.message:find("MD013/", 1, true)
        end, parse(...))
      end
    end,
  },
}
