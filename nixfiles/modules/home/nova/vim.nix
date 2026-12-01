{ config, lib, pkgs, ... }:

let
  cfg = config.nova.user;
in
{
  config = lib.mkIf cfg.enable {
    programs.vim = {
      enable = true;

      plugins = with pkgs.vimPlugins; [
        catppuccin-vim
        ale
        lightline-vim
        vim-fugitive
      ];

      defaultEditor = true;

      extraConfig = ''
        " Interface
        set number
        set laststatus=2
        set showmatch
        set showbreak=↳
        set cursorlineopt=number

        " Search
        set ignorecase
        set smartcase
        set hlsearch
        set incsearch
        set gdefault

        " Folding
        set foldlevel=99
        set foldmethod=indent

        " Indentation
        set autoindent
        set shiftround
        set copyindent
        set breakindent
        set shiftwidth=2
        set tabstop=2
        set expandtab
        set wrap
        set linebreak

        " Navigation
        set scrolloff=1
        set sidescrolloff=1
        set nostartofline

        " Command-line completion
        set wildmenu
        set wildmode=longest:full,full
        set wildignorecase

        " Clipboard and terminal
        set clipboard=unnamedplus
        set mouse=a
        set hidden
        set encoding=utf-8
        set termguicolors

        " Highlighting
        syntax enable
        filetype plugin indent on

        " Colourscheme
        augroup BackgroundOverride
          autocmd!
          autocmd ColorScheme * highlight Normal guibg=#000000 ctermbg=NONE
          autocmd ColorScheme * highlight NormalNC guibg=#000000 ctermbg=NONE
          autocmd ColorScheme * highlight NonText guibg=NONE ctermbg=NONE
        augroup END
        colorscheme catppuccin_mocha

        " Whitespace highlighter
        highlight ExtraWhitespace ctermbg=NONE guibg=#f5e0dc
        match ExtraWhitespace /\s\+$/

        " Performance
        augroup LargeFile
          autocmd!
          autocmd BufReadPost *
            \ if getfsize(expand("%")) >= 1024 * 1024 |
            \ setlocal noswapfile |
            \ setlocal syntax=off |
            \ endif
        augroup END

        " Keybinds
        command! Yazi terminal yazi
        command! Y terminal yazi
        command! Zellij terminal zellij
        command! Z terminal zellij

        " Linter options
        let g:ale_enabled = 1

        " Explicitly select configured linters only
        let g:ale_linters_explicit = 1

        " Automatic linting
        let g:ale_lint_on_enter = 1
        let g:ale_lint_on_save = 1
        let g:ale_lint_on_text_changed = 'normal'
        let g:ale_lint_on_insert_leave = 1

        " Performance
        let g:ale_lint_delay = 300
        let g:ale_maximum_file_size = 500000

        " Linters by filetype
        let g:ale_linters = {
        \   'python': ['ruff'],
        \   'javascript': ['biome'],
        \   'javascriptreact': ['biome'],
        \   'typescript': ['biome'],
        \   'typescriptreact': ['biome'],
        \   'json': ['biome'],
        \   'jsonc': ['biome'],
        \   'html': ['htmlhint'],
        \   'css': ['stylelint'],
        \   'c': ['clang'],
        \   'cpp': ['clangtidy'],
        \   'nix': ['statix', 'deadnix'],
        \   'sh': ['shellcheck'],
        \   'bash': ['shellcheck'],
        \   'markdown': ['markdownlint'],
        \   'xml': ['xmllint'],
        \   'yaml': ['yamllint'],
        \}

        " Diagnostics
        let g:ale_set_signs = 1
        let g:ale_set_highlights = 1
        let g:ale_set_loclist = 1
        let g:ale_set_quickfix = 0

        let g:ale_sign_error = '✘'
        let g:ale_sign_warning = '▲'
        let g:ale_sign_info = 'ℹ'

        " Diagnostic message format
        let g:ale_echo_msg_format = '[%linter%] %s [%severity%]'

        " Clangd
        let g:clangd_args = ['--background-index=false']

        augroup WebFiletypes
          autocmd!
          autocmd BufRead,BufNewFile *.mjs setfiletype javascript
          autocmd BufRead,BufNewFile *.jsx setfiletype javascriptreact
          autocmd BufRead,BufNewFile *.tsx setfiletype typescriptreact
          autocmd BufRead,BufNewFile *.jsonc setfiletype jsonc
        augroup END

        " Lightline - Powerline-inspired statusline
        let g:lightline = {
        \ 'colorscheme': 'catppuccin_mocha',
        \ 'active': {
        \   'left': [
        \     [ 'mode', 'paste' ],
        \     [ 'gitbranch', 'readonly', 'filename', 'modified' ]
        \   ],
        \   'right': [
        \     [ 'lineinfo' ],
        \     [ 'percent' ],
        \     [ 'fileformat', 'fileencoding', 'filetype' ]
        \   ]
        \ },
        \ 'component_function': {
        \   'gitbranch': 'FugitiveHead'
        \ },
        \ 'separator': {
        \   'left': '',
        \   'right': ''
        \ },
        \ 'subseparator': {
        \   'left': '',
        \   'right': ''
        \ }
        \ }

        let g:lightline#colorscheme#catppuccin_mocha#palette = {
        \ 'normal': {
        \   'left': [[ '#191724', '#eb6f92', 235, 211 ], [ '#e0def4', '#403d52', 251, 238 ]],
        \   'middle': [[ '#f5c2e7', '#26233a', 251, 235 ]],
        \   'right': [[ '#191724', '#eb6f92', 235, 211 ], [ '#e0def4', '#403d52', 251, 238 ]]
        \ },
        \ 'insert': {
        \   'left': [[ '#191724', '#c4a7e7', 235, 146 ], [ '#e0def4', '#403d52', 251, 238 ]],
        \   'middle': [[ '#f5c2e7', '#26233a', 251, 235 ]],
        \   'right': [[ '#191724', '#c4a7e7', 235, 146 ], [ '#e0def4', '#403d52', 251, 238 ]]
        \ },
        \ 'visual': {
        \   'left': [[ '#191724', '#f6c177', 235, 222 ], [ '#e0def4', '#403d52', 251, 238 ]],
        \   'middle': [[ '#f5c2e7', '#26233a', 251, 235 ]],
        \   'right': [[ '#191724', '#f6c177', 235, 222 ], [ '#e0def4', '#403d52', 251, 238 ]]
        \ },
        \ 'replace': {
        \   'left': [[ '#191724', '#eb6f92', 235, 211 ], [ '#e0def4', '#403d52', 251, 238 ]],
        \   'middle': [[ '#f5c2e7', '#26233a', 251, 235 ]],
        \   'right': [[ '#191724', '#eb6f92', 235, 211 ], [ '#e0def4', '#403d52', 251, 238 ]]
        \ },
        \ 'inactive': {
        \   'left': [[ '#908caa', '#26233a', 245, 235 ]],
        \   'middle': [[ '#908caa', '#191724', 245, 235 ]],
        \   'right': [[ '#908caa', '#26233a', 245, 235 ]]
        \ }
        \ }

        " Clang-Tidy checks
        let g:ale_cpp_clangtidy_checks = [
        \   'bugprone-*',
        \   'clang-analyzer-*',
        \   'performance-*',
        \   'modernize-*',
        \   'portability-*',
        \   'readability-*',
        \   '-readability-magic-numbers',
        \   '-readability-identifier-length',
        \   '-readability-braces-around-statements',
        \   '-readability-else-after-return',
        \   '-readability-implicit-bool-conversion',
        \   '-modernize-use-trailing-return-type',
        \   '-modernize-avoid-c-arrays',
        \   '-modernize-use-auto',
        \   '-modernize-use-nodiscard',
        \]

        " Biome
        let g:ale_javascript_biome_options = 'lint --max-diagnostics=100'
        let g:ale_typescript_biome_options = 'lint --max-diagnostics=100'
        let g:ale_json_biome_options = 'lint --max-diagnostics=100'
      '';
    };

    home.packages = with pkgs; [
      # Python
      ruff

      # HTML
      htmlhint

      # CSS
      stylelint

      # JavaScript / TypeScript liner
      biome

      # C / C++
      clang-tools

      # Nix
      statix
      deadnix

      # Bash
      shellcheck

      # Markdown
      markdownlint-cli2

      # XML
      libxml2

      # YAML
      yamllint
    ];
  };
}
