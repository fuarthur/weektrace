import io
import unittest
from zipfile import ZipFile

from weektrace.data import aggregate, load_daily, write_daily


class CourseData(unittest.TestCase):
    def test_only_in_range_clicks_contribute_to_course_totals(self):
        with ZipFile(io.BytesIO(), "w") as source:
            source.writestr(
                "courses.csv",
                "code_module,code_presentation,module_presentation_length\n"
                "AAA,2013J,3\nAAA,2014J,2\n",
            )
            source.writestr(
                "studentVle.csv",
                "code_module,code_presentation,id_student,id_site,date,sum_click\n"
                "AAA,2013J,reader,site,-1,5\n"
                "AAA,2013J,reader,site,0,11\n"
                "AAA,2013J,another,site,0,2\n"
                "AAA,2013J,reader,site,2,7\n"
                "AAA,2013J,reader,site,3,9\n"
                "AAA,2014J,reader,site,0,50\n",
            )
            data = aggregate(source)

        output = io.StringIO()
        write_daily(data, output)
        self.assertEqual(
            output.getvalue(),
            "module,presentation,day,clicks\n"
            "AAA,2013J,0,13\nAAA,2013J,1,0\nAAA,2013J,2,7\n"
            "AAA,2014J,0,50\nAAA,2014J,1,0\n",
        )
        output.seek(0)
        self.assertEqual(load_daily(output), data)

    def test_rejects_ambiguous_data(self):
        header = "module,presentation,day,clicks\n"
        for body in (
            "",
            "A,X,1,1\n",
            "A,X,0,8\nA,X,0,9\n",
            "A,X,0,1\nA,X,2,9\n",
            "A,X,0,-1\n",
            "A,X,0,1.0\n",
            "A,,0,12\n",
            "<script>,X,0,1\n",
            "=cmd,X,0,1\n",
            "A,X,0,1,unexpected\n",
        ):
            with self.subTest(body=body), self.assertRaises(ValueError):
                load_daily(io.StringIO(header + body))
        with self.assertRaises(ValueError):
            load_daily(io.StringIO("module,presentation,clicks,day\nA,B,0,0\n"))
