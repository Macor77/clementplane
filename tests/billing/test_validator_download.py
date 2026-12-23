"""The CI installer must retain the original sources and pinned SHA-256 digests."""
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import prepare_validators as tool


class ValidatorDownloadTest(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory=Path(tmp.name)
        self.url=tool.ASSETS["oasis.zip"][0]

    @patch.object(tool.time,"sleep")
    @patch.object(tool.urllib.request,"urlopen")
    def test_limit_then_success_respects_retry_after(self,read,sleep):
        read.side_effect=[HTTPError(self.url,429,"limit",{"Retry-After":"12"},None), BytesIO(b"ok")]
        target=self.directory/"asset"
        tool.download("oasis.zip",self.url,target)
        self.assertEqual(target.read_bytes(),b"ok")
        self.assertEqual([call.args[0] for call in read.call_args_list],[self.url,self.url])
        sleep.assert_called_once_with(12)

    @patch.object(tool.time,"sleep")
    @patch.object(tool.urllib.request,"urlopen")
    def test_persistent_rate_limit_fails_closed(self,read,sleep):
        read.side_effect=[HTTPError(self.url,429,"limit",{},None) for _ in range(4)]
        with self.assertRaises(HTTPError):
            tool.prepare(self.directory)
        self.assertEqual(read.call_count,4)
        self.assertEqual(sleep.call_count,3)
        self.assertEqual(list(self.directory.iterdir()),[])

    @patch.object(tool.urllib.request,"urlopen")
    def test_incorrect_bytes_are_never_installed(self,read):
        read.return_value=BytesIO(b"invalid")
        with self.assertRaisesRegex(ValueError,"Empreinte invalide"):
            tool.prepare(self.directory)
        read.assert_called_once()
        self.assertEqual(list(self.directory.iterdir()),[])
